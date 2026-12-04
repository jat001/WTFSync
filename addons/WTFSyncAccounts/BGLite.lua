local _, ns = ...

local tbl = {
    "PlayerItemsLevel",
    "playerInfo",
    "FBCD",
    "Money",
    "QuestCD",
    "tradeSkillCooldown",
    "HistoryList",
    "History",
    "equip",
    "realmName",
    "bag",
    "RaidCD",
    "MONEY",
    "worldBossCD",
    "roleOverviewNote",
    "buffCD",
    "legendaryCloak",
}

local function mergeAccounts(target, accounts)
    local own = BiaoGe or {}
    for _, name in ipairs(tbl) do target[name] = {} end
    target.accountName = {}
    for _, account in ipairs(accounts) do
        for name, source in pairs(account.data) do
            local section = target[name]
            if section then
                if name == "HistoryList" or name == "History" then
                    for raid, entries in pairs(source) do
                        local destination = section[raid] or {}
                        section[raid] = destination
                        if name == "HistoryList" then
                            for _, value in ipairs(entries) do destination[#destination + 1] = value end
                        else
                            local saved = own[name] and own[name][raid] or {}
                            for key, value in pairs(entries) do
                                if not saved[key] then destination[key] = value end
                            end
                        end
                    end
                elseif name == "realmName" then
                    for realm, value in pairs(source) do section[realm] = value end
                else
                    for realm, players in pairs(source) do
                        if type(realm) == "number" then
                            local destination = section[realm] or {}
                            section[realm] = destination
                            local saved = own[name] and own[name][realm] or {}
                            for player, value in pairs(players) do
                                if not saved[player] then destination[player] = value end
                            end
                        end
                    end
                    if name == "playerInfo" then
                        target.accountName[account.id] = source
                    end
                end
            end
        end
    end
end

ns.register("BGLite", "BiaoGeAccounts", function(getAccounts)
    if BiaoGeAccounts then return end
    local empty = {}
    for _, name in ipairs(tbl) do empty[name] = {} end
    empty.accountName = {}

    -- The role overview reads a field before checking if BiaoGeAccounts is loaded.
    -- Preserve the global and addon identity expected by existing extensions.
    BiaoGeAccounts = setmetatable({}, { __index = function(target, name)
        if not empty[name] then return nil end
        local accounts = getAccounts()
        if not accounts then return empty[name] end
        setmetatable(target, nil)
        mergeAccounts(target, accounts)
        return target[name]
    end })
end)
