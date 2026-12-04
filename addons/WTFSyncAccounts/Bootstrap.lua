local addonName, ns = ...
local modules, payloads, loading = {}, {}, {}
local metadata = C_AddOns and C_AddOns.GetAddOnMetadata or GetAddOnMetadata
local isLoaded = C_AddOns and C_AddOns.IsAddOnLoaded or IsAddOnLoaded
local load = C_AddOns and C_AddOns.LoadAddOn or LoadAddOn

-- Only generated payload addons register here; upgrade replaces their old TOCs.
WTFSyncAccounts_RegisterPayload = function(name, data)
    payloads[name] = data
end

local function getAccounts(name)
    if payloads[name] and not loading[name] then return payloads[name] end
    if loading[name] or not load then return nil end
    loading[name] = true
    local ok, loaded = pcall(load, name)
    loading[name] = nil
    if not ok or not loaded then
        payloads[name] = nil
        return nil
    end
    return payloads[name]
end

function ns.register(host, name, attach)
    modules[host] = { name = name, attach = attach }
end

local function activate(host)
    local module = modules[host]
    if not module or module.active or not metadata or metadata(module.name, "X-WTFSync-Payload") ~= "2" then return end
    module.active = true
    module.attach(function() return getAccounts(module.name) end)
end

local frame = CreateFrame("Frame")
frame:RegisterEvent("ADDON_LOADED")
frame:SetScript("OnEvent", function(_, _, name)
    if name == addonName then
        -- Dependencies and other addons may already be loaded before the launcher.
        for host in pairs(modules) do
            if isLoaded and isLoaded(host) then activate(host) end
        end
    else
        activate(name)
    end
end)
