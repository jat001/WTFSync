local _, ns = ...

ns.register("BagSync", "BagSyncAccounts", function(getAccounts)
    local host = BagSync
    local data = host and host.GetModule and host:GetModule("Data", true)
    local unit = host and host.GetModule and host:GetModule("Unit", true)
    local tooltip = host and host.GetModule and host:GetModule("Tooltip", true)
    local details = host and host.GetModule and host:GetModule("Details", true)
    if not data or type(data.IterateUnits) ~= "function" or not unit
        or type(unit.GetPlayerInfo) ~= "function" or type(unit.CompareRealms) ~= "function"
        or type(unit.CheckConnectedRealm) ~= "function" then
        print("BagSyncAccounts：当前 BagSync 的库存查询接口不兼容。")
        return
    end

    local function normalizedRealm(realm)
        if host.IsForever and unit.GetForeverRealmFromServer then
            return unit:GetForeverRealmFromServer(realm) or realm
        end
        return realm
    end

    local function identity(realm, name, isGuild)
        if host.IsForever and not isGuild then
            return "character\031" .. name:gsub("[%s%-]+", " "):lower()
        end
        return normalizedRealm(realm):gsub("[%s%-]+", ""):lower() .. "\031" .. name:lower()
    end

    local function eachUnit(realms, visit)
        for realm, units in pairs(realms or {}) do
            if type(realm) == "string" and not realm:find("§", 1, true) and type(units) == "table" then
                for name, record in pairs(units) do
                    if type(name) == "string" and name ~= "" and not name:find("§", 1, true)
                        and type(record) == "table" then
                        visit(realm, name, record, name:find("©", 1, true) ~= nil)
                    end
                end
            end
        end
    end

    local candidates
    local function importedUnits()
        if candidates then return candidates end
        local payload = getAccounts()
        if not payload then return {} end
        local accounts = {}
        for _, account in ipairs(payload) do accounts[#accounts + 1] = account end
        table.sort(accounts, function(a, b)
            if a.updatedAt ~= b.updatedAt then return a.updatedAt > b.updatedAt end
            return a.id < b.id
        end)
        candidates = {}
        for _, account in ipairs(accounts) do
            eachUnit(account.realms, function(realm, name, record, isGuild)
                candidates[#candidates + 1] = { realm = normalizedRealm(realm), name = name, data = record,
                    isGuild = isGuild, externalAccount = account.id, identity = identity(realm, name, isGuild) }
            end)
        end
        return candidates
    end

    local function characterGuid(record, isGuild)
        return not isGuild and type(record.guid) == "string" and record.guid ~= "" and record.guid or nil
    end

    local function localKeys()
        local names, guids = {}, {}
        eachUnit(BagSyncDB, function(realm, name, record, isGuild)
            names[identity(realm, name, isGuild)] = true
            local guid = characterGuid(record, isGuild)
            if guid then guids[guid] = true end
        end)
        return names, guids
    end

    local function canInclude(candidate, player, isConnected, isXRGuild, filterList, dumpAll)
        if dumpAll then return true end
        local opts = host.options or {}
        local isCurrentRealm = player.realm and unit:CompareRealms(candidate.realm, player.realm)
        local realmFilter = filterList and filterList[candidate.realm]
        if not (realmFilter or isCurrentRealm or opts.enableBNET or (opts.enableCR ~= false and isConnected) or isXRGuild) then
            return false
        end
        if filterList then return type(realmFilter) ~= "table" or realmFilter[candidate.name] == true end

        local tracking = host.tracking or {}
        local blacklist = host.db and host.db.blacklist or {}
        if candidate.isGuild then return tracking.guild ~= false and not blacklist[candidate.name .. candidate.realm] end
        return not isXRGuild and not blacklist[candidate.name]
            and (opts.enableFaction ~= false or not player.faction or not candidate.data.faction
                or player.faction == candidate.data.faction)
    end

    local function expireImportedMail(record)
        if type(record.mailbox) ~= "table" or type(host.Split) ~= "function" or type(time) ~= "function" then return end
        local now = time()
        local keep
        for index, item in ipairs(record.mailbox) do
            local _, _, options = host:Split(item)
            local expires = options and tonumber(options.mailexp)
            if expires and expires <= now then
                if not keep then
                    keep = {}
                    for previous = 1, index - 1 do keep[previous] = record.mailbox[previous] end
                end
            elseif keep then
                keep[#keep + 1] = item
            end
        end
        -- Only the companion's in-memory copy is adjusted.
        if keep then record.mailbox = keep end
    end

    local detailDepth = 0
    local originalIterator = data.IterateUnits
    data.IterateUnits = function(self, dumpAll, filterList)
        local localIterator = originalIterator(self, dumpAll, filterList)
        -- Explicit false is used by item searches, search filters, and item tooltips.
        -- Calls from profile management, migrations and background cleanup stay local.
        if dumpAll ~= false and detailDepth == 0 then return localIterator end
        local extras = importedUnits()
        if #extras == 0 then return localIterator end
        local index = 0
        local viewingAll = dumpAll == true
        local player = unit:GetPlayerInfo(true) or {}
        local opts = host.options or {}
        local names, guids = localKeys()
        local readingLocal = true
        return function()
            if readingLocal then
                local own = localIterator()
                if own then return own end
                readingLocal = false
            end
            while true do
                index = index + 1
                local candidate = extras[index]
                if not candidate then return end
                local guid = characterGuid(candidate.data, candidate.isGuild)
                if not names[candidate.identity] and not (guid and guids[guid]) then
                    names[candidate.identity] = true
                    if guid then guids[guid] = true end
                    local connected = unit:CheckConnectedRealm(candidate.realm)
                    local xrGuild = not viewingAll and not filterList and opts.enableCR == false and not opts.enableBNET
                        and connected and player.guildrealm and unit:CompareRealms(candidate.realm, player.guildrealm)
                        and not unit:CompareRealms(candidate.realm, player.realm) or false
                    if canInclude(candidate, player, connected, xrGuild, filterList, viewingAll) then
                        expireImportedMail(candidate.data)
                        return { realm = candidate.realm, name = candidate.name, data = candidate.data,
                            isGuild = candidate.isGuild, isConnectedRealm = connected,
                            isXRGuild = xrGuild and candidate.isGuild, externalAccount = candidate.externalAccount }
                    end
                end
            end
        end
    end

    if details and type(details.CreateList) == "function" then
        local originalCreateList = details.CreateList
        details.CreateList = function(self, ...)
            detailDepth = detailDepth + 1
            local ok, result = pcall(originalCreateList, self, ...)
            detailDepth = detailDepth - 1
            if not ok then error(result, 0) end
            return result
        end
    end

    if tooltip and type(tooltip.ColorizeUnit) == "function" then
        local originalColorize = tooltip.ColorizeUnit
        tooltip.ColorizeUnit = function(self, record, ...)
            local label = originalColorize(self, record, ...)
            if label and record.externalAccount then return label .. " *" end
            return label
        end
    end

    -- The native item total has one warband slot. Keep account snapshots separate.
    local function searchWarbands(text)
        local id = text:match("^%s*(%d+)%s*$")
        if not id then print("BagSyncAccounts：用 /bsaccounts 物品编号 查找其他账号的战团银行快照。") return end
        local player = unit:GetPlayerInfo(true) or {}
        local currentIdentity = player.realm and player.name and identity(player.realm, player.name, false)
        local currentGuid = host.db and host.db.player and characterGuid(host.db.player, false)
        local found = false
        for _, account in ipairs(getAccounts() or {}) do
            local bank = account.realms["warband§"]
            if type(bank) == "table" then
                local isCurrent = false
                eachUnit(account.realms, function(realm, name, record, isGuild)
                    if not isGuild and ((currentGuid and characterGuid(record, false) == currentGuid)
                        or (currentIdentity and identity(realm, name, false) == currentIdentity)) then isCurrent = true end
                end)
                if not isCurrent then
                    local count = tooltip:AddItems({ data = bank, isWarbandBank = true }, id, "warband", {})
                    if count and count > 0 then
                        print("BagSyncAccounts：账号 " .. account.id .. " 的战团银行有物品 #" .. id .. " ×" .. count)
                        found = true
                    end
                end
            end
        end
        if not found then print("BagSyncAccounts：其他账号的战团银行没有匹配记录。") end
    end

    if tooltip and type(tooltip.AddItems) == "function" then
        SLASH_BAGSYNCACCOUNTS1 = "/bsaccounts"
        SlashCmdList.BAGSYNCACCOUNTS = searchWarbands
    end
end)
