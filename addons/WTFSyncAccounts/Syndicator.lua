local _, ns = ...

ns.register("Syndicator", "SyndicatorAccounts", function(getAccounts)
    local containers = {
        { "bags", "背包" }, { "bank", "银行" }, { "mail", "邮件" },
        { "equipped", "装备" }, { "void", "虚空仓库" }, { "auctions", "拍卖" },
    }

    local function tableOrEmpty(value)
        return type(value) == "table" and value or {}
    end

    local function ownerIdentity(record, kind)
        local details = tableOrEmpty(tableOrEmpty(record).details)
        local name = details[kind]
        local realm = kind == "guild" and (details.realm or tableOrEmpty(details.realms)[1])
            or details.realmNormalized or details.realm
        if type(name) ~= "string" or name == "" or type(realm) ~= "string" then return nil end
        return name:lower() .. "\031" .. realm:lower(), name, realm, details
    end

    local function ownerCandidates(accounts)
        local candidates = { character = {}, guild = {} }
        for _, account in ipairs(accounts) do
            for kind, owners in pairs(candidates) do
                local records = account.data[kind == "character" and "Characters" or "Guilds"]
                for savedKey, record in pairs(tableOrEmpty(records)) do
                    local key, name, realm, details = ownerIdentity(record, kind)
                    local previous = key and owners[key]
                    if key and (not previous or account.updatedAt > previous.account.updatedAt) then
                        owners[key] = { kind = kind, identity = key, savedKey = savedKey, name = name,
                            realm = realm, details = details, record = record, account = account }
                    end
                end
            end
        end
        return candidates
    end

    local function itemIdentity(item)
        if type(item) ~= "table" then return nil end
        local link = type(item.itemLink) == "string" and item.itemLink or nil
        local key, name = nil, nil
        if link then
            key, name = link:match("|H([%a]+:%d+)[^|]*|h%[(.-)%]|h")
        end
        if key then return key, name, link end
        if type(item.itemID) == "number" and item.itemID > 0 and item.itemID % 1 == 0 then
            return "item:" .. item.itemID, "物品 #" .. item.itemID
        end
    end

    local function countSlots(index, owner, slots, container)
        for _, item in pairs(tableOrEmpty(slots)) do
            local key, name, link = itemIdentity(item)
            if key and type(item.itemCount) == "number" and item.itemCount > 0 and item.itemCount < math.huge then
                local itemData = index[key]
                if not itemData then
                    itemData = { name = name, link = link, owners = {} }
                    index[key] = itemData
                elseif not itemData.link and link then
                    itemData.name, itemData.link = name, link
                end
                local counts = itemData.owners[owner] or {}
                counts[container] = (counts[container] or 0) + item.itemCount
                itemData.owners[owner] = counts
            end
        end
    end

    local function countBankTabs(index, owner, tabs, requirePermission)
        for _, tab in pairs(tableOrEmpty(tabs)) do
            if type(tab) == "table" and tab.isViewable ~= false and (not requirePermission or tab.isViewable) then
                countSlots(index, owner, tab.slots, "bank")
            end
        end
    end

    local function countCharacter(index, owner)
        local record = owner.record
        for _, container in ipairs({ "bags", "bank", "void" }) do
            for _, slots in pairs(tableOrEmpty(record[container])) do
                countSlots(index, owner, slots, container)
            end
        end
        for _, container in ipairs({ "mail", "equipped", "auctions" }) do
            countSlots(index, owner, record[container], container)
        end
        for _, slots in pairs(tableOrEmpty(record.containerInfo)) do
            countSlots(index, owner, slots, "equipped")
        end
        countBankTabs(index, owner, record.bankTabs, false)
    end

    local inventoryIndex
    local function getIndex()
        if inventoryIndex then return inventoryIndex end
        local accounts = getAccounts()
        if not accounts then return {} end
        local index = {}
        for kind, owners in pairs(ownerCandidates(accounts)) do
            for _, owner in pairs(owners) do
                local details = owner.details
                if not details.hidden and tableOrEmpty(details.show).inventory ~= false then
                    if kind == "character" then countCharacter(index, owner)
                    else countBankTabs(index, owner, owner.record.bank, true) end
                end
            end
        end
        for _, account in ipairs(accounts) do
            local saved = tableOrEmpty(account.data.Warband)
            local bank = type(saved[1]) == "table" and saved[1] or saved
            if tableOrEmpty(bank.details).inventory ~= false then
                countBankTabs(index, { kind = "warband", name = "战团银行", account = account }, bank.bank, false)
            end
        end
        inventoryIndex = index
        return index
    end

    local function localOwners()
        local saved = tableOrEmpty(SYNDICATOR_DATA)
        local records = { character = tableOrEmpty(saved.Characters), guild = tableOrEmpty(saved.Guilds) }
        local keys = { character = {}, guild = {} }
        for kind, owners in pairs(records) do
            for _, owner in pairs(owners) do
                local key = ownerIdentity(owner, kind)
                if key then keys[kind][key] = true end
            end
        end
        return records, keys
    end

    local function isExternal(owner, records, keys, current)
        if owner.kind == "warband" then
            -- Warband banks may be shared between game accounts. Search labels each snapshot by account.
            return not current or not tableOrEmpty(owner.account.data.Characters)[current]
        end
        return not records[owner.kind][owner.savedKey] and not keys[owner.kind][owner.identity]
    end

    local function currentCharacter()
        return Syndicator.API.GetCurrentCharacter()
    end

    local function connectedRealms(records, current)
        local realms = {}
        local _, _, realm = ownerIdentity(records.character[current], "character")
        if realm then realms[realm] = true end
        if not (RegionalUniqueNamesEnabled and RegionalUniqueNamesEnabled()) and GetAutoCompleteRealms then
            for _, connected in ipairs(tableOrEmpty(GetAutoCompleteRealms())) do realms[connected] = true end
        end
        if not next(realms) and GetNormalizedRealmName then realms[GetNormalizedRealmName() or ""] = true end
        return realms
    end

    local function addTooltipEntries(result, key, sameRealm, sameFaction)
        local item = getIndex()[key]
        if not item then return result end
        local records, keys = localOwners()
        local current = currentCharacter()
        local realms = sameRealm and connectedRealms(records, current)
        local faction = sameFaction and UnitFactionGroup("player")
        for owner, counts in pairs(item.owners) do
            if owner.kind ~= "warband" and isExternal(owner, records, keys, current)
                and (not sameRealm or realms[owner.realm]) and (not sameFaction or owner.details.faction == faction) then
                if owner.kind == "character" then
                    local details = owner.details
                    local colors = CUSTOM_CLASS_COLORS or RAID_CLASS_COLORS or {}
                    local usableRace = type(details.race) == "string" and (details.sex == 1 or details.sex == 2 or details.sex == 3)
                    table.insert(result.characters, {
                        character = owner.name, realmNormalized = owner.realm,
                        className = colors[details.className] and details.className or nil,
                        race = usableRace and details.race or nil, sex = details.sex,
                        bags = counts.bags or 0, bank = counts.bank or 0, mail = counts.mail or 0,
                        equipped = counts.equipped or 0, void = counts.void or 0, auctions = counts.auctions or 0,
                        externalAccount = owner.account.id,
                    })
                else
                    table.insert(result.guilds, { guild = owner.name, realmNormalized = owner.realm,
                        bank = counts.bank or 0, externalAccount = owner.account.id })
                end
            end
        end
        return result
    end

    -- Syndicator copies this mixin into its summary frame at PLAYER_LOGIN.
    -- Hook only the query result; the saved database and frozen API stay owned by Syndicator.
    local mixin = SyndicatorItemSummariesMixin
    local originalTooltip = mixin and mixin.GetTooltipInfo
    if type(originalTooltip) == "function" then
        mixin.GetTooltipInfo = function(self, key, sameRealm, sameFaction, ...)
            local result = originalTooltip(self, key, sameRealm, sameFaction, ...)
            if type(result) ~= "table" or type(result.characters) ~= "table"
                or type(result.guilds) ~= "table" then return result end
            return addTooltipEntries(result, key, sameRealm, sameFaction)
        end
    else
        print("SyndicatorAccounts：当前 Syndicator 的物品提示接口不兼容，仍可使用 /synaccounts 搜索。")
    end

    local function search(text)
        local query = text:match("^%s*(.-)%s*$"):lower()
        if query == "" then
            print("SyndicatorAccounts：用 /synaccounts 物品名或物品编号 搜索其他账号。")
            return
        end
        local records, keys = localOwners()
        local current = currentCharacter()
        local matches = {}
        for key, item in pairs(getIndex()) do
            if key:match(":(%d+)$") == query or item.name:lower():find(query, 1, true) then
                for owner, counts in pairs(item.owners) do
                    if isExternal(owner, records, keys, current) then
                        local locations = {}
                        for _, container in ipairs(containers) do
                            if counts[container[1]] then
                                locations[#locations + 1] = container[2] .. " ×" .. counts[container[1]]
                            end
                        end
                        local location = owner.realm and owner.realm ~= "" and (owner.name .. "-" .. owner.realm) or owner.name
                        matches[#matches + 1] = (item.link or item.name) .. "　" .. location
                            .. "（" .. owner.account.id .. "）　" .. table.concat(locations, "，")
                    end
                end
            end
        end
        table.sort(matches)
        for i = 1, math.min(30, #matches) do print(matches[i]) end
        if #matches == 0 then print("SyndicatorAccounts：其他账号没有匹配的物品记录。") end
        if #matches > 30 then print("SyndicatorAccounts：共 " .. #matches .. " 条。可用物品编号缩小范围。") end
    end

    SLASH_SYNDICATORACCOUNTS1 = "/synaccounts"
    SlashCmdList.SYNDICATORACCOUNTS = search
end)
