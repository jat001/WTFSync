local _, ns = ...

ns.register("BGNext", "BGNextAccounts", function(getAccounts)
    local bgNext = BG and BG.BGNext
    local view = bgNext and bgNext.OwnCharactersView
    local entry = bgNext and bgNext.RoleOverviewEntry
    if not view or type(view.project) ~= "function" or not entry or type(entry.deleteRequest) ~= "function" then
        print("BGNextAccounts：当前 BGNext 的角色总览接口不兼容。")
        return
    end

    local importedPrefix = "BGNextAccounts:"
    local originalProject = view.project
    local originalDeleteRequest = entry.deleteRequest

    local function characterKey(family, realmId, player)
        if type(realmId) ~= "number" or type(player) ~= "string" or player == "" then return nil end
        if family == "forever" then
            -- Complete Forever names are unique across the region.
            local name = player:gsub("[%s%-]+", " "):gsub("^%s+", ""):gsub("%s+$", ""):lower()
            return name:find(" ", 1, true) and name or nil
        end
        return tostring(realmId) .. "\031" .. player
    end

    local function observedAt(snapshot)
        return type(snapshot.updatedAt) == "number" and snapshot.updatedAt or 0
    end

    local function importedSnapshots(accounts, family, localKeys)
        local snapshots, order = {}, {}
        for _, account in ipairs(accounts) do
            local realms = account.families[family]
            if type(realms) == "table" then
                for realmId, players in pairs(realms) do
                    if type(players) == "table" then
                        for player, snapshot in pairs(players) do
                            local key = characterKey(family, realmId, player)
                            if key and not localKeys[key] and type(snapshot) == "table"
                                and snapshot.player == player and snapshot.realmId == realmId then
                                local previous = snapshots[key]
                                if not previous then order[#order + 1] = key end
                                if not previous or observedAt(snapshot) > observedAt(previous) then
                                    snapshots[key] = snapshot
                                end
                            end
                        end
                    end
                end
            end
        end
        return snapshots, order
    end

    local function markImportedRows(section, family, imported)
        for _, row in ipairs(section and section.rows or {}) do
            local key = characterKey(family, row.realmId, row.player)
            if key and imported[key] then
                -- BGNext preserves the row key through layout and right-click dispatch.
                row.key = importedPrefix .. row.key
                row.display = row.display .. " *"
            end
        end
    end

    view.project = function(input, ...)
        if type(input) ~= "table" or type(input.family) ~= "string" then
            return originalProject(input, ...)
        end
        local accounts = getAccounts()
        if not accounts or not next(accounts) then return originalProject(input, ...) end

        local family, merged, localKeys = input.family, {}, {}
        for _, snapshot in ipairs(input.snapshots or {}) do
            merged[#merged + 1] = snapshot
            local key = characterKey(family, snapshot.realmId, snapshot.player)
            if key then localKeys[key] = true end
        end
        local current = characterKey(family, input.currentRealmId, input.currentPlayer)
        if current then localKeys[current] = true end

        local imported, order = importedSnapshots(accounts, family, localKeys)
        if #order == 0 then return originalProject(input, ...) end
        for _, key in ipairs(order) do merged[#merged + 1] = imported[key] end

        -- Merge only for this render. BGNext still owns its local character store.
        local displayInput = {}
        for key, value in pairs(input) do displayInput[key] = value end
        displayInput.snapshots = merged
        local projection = originalProject(displayInput, ...)
        if projection then
            markImportedRows(projection.raid, family, imported)
            markImportedRows(projection.resource, family, imported)
        end
        return projection
    end

    entry.deleteRequest = function(row, ...)
        if type(row) == "table" and type(row.key) == "string"
            and row.key:sub(1, #importedPrefix) == importedPrefix then return nil end
        return originalDeleteRequest(row, ...)
    end
end)
