-- Addon Mockery Forever generic fake game: stand-ins for Blizzard's XML templates that addons
-- inherit. Forever's own XML isn't downloaded (only its Lua), so these are small hand-made
-- versions with the real names and parentKeys (from Forever's template files), built by xml.lua
-- like an addon's own templates. Mixins and handlers are left out unless the fake game has them.

local function E(t, a, c) return { t = t, a = a or {}, c = c or {}, line = 0 } end
local function Size(x, y) return E("Size", { x = tostring(x), y = tostring(y) }) end
local function At(point, x, y, rel, relPoint)
  return E("Anchor", { point = point, x = x and tostring(x), y = y and tostring(y), relativeKey = rel, relativePoint = relPoint })
end
local function Anchors(...) return E("Anchors", nil, { ... }) end
local function Layer(level, ...) return E("Layer", { level = level }, { ... }) end
local function Layers(...) return E("Layers", nil, { ... }) end
local function Frames(...) return E("Frames", nil, { ... }) end

local ui = {}
local function Add(node) ui[#ui + 1] = node end

-- ItemButton (an intrinsic Button, Blizzard_ItemButton): icon, Count, Stock, overlays, slot art.
Add(E("Button", { name = "ItemButton", intrinsic = "true", mixin = "ItemButtonMixin" }, {
  Size(37, 37),
  Layers(
    Layer("BORDER", E("Texture", { name = "$parentIconTexture", parentKey = "icon" })),
    Layer("ARTWORK",
      E("FontString", { name = "$parentCount", parentKey = "Count", inherits = "NumberFontNormal", justifyH = "RIGHT", hidden = "true" },
        { Anchors(At("BOTTOMRIGHT", -5, 2)) }),
      E("FontString", { name = "$parentStock", parentKey = "Stock", inherits = "NumberFontNormalYellow", justifyH = "LEFT", hidden = "true" },
        { Anchors(At("TOPLEFT", 0, -2)) })),
    Layer("OVERLAY",
      E("Texture", { name = "$parentSearchOverlay", parentKey = "searchOverlay", setAllPoints = "true", hidden = "true" }),
      E("Texture", { parentKey = "ItemContextOverlay", setAllPoints = "true", hidden = "true" }),
      E("Texture", { parentKey = "IconBorder", file = "Interface\\Common\\WhiteIconFrame", hidden = "true" }, { Size(37, 37), Anchors(At("CENTER")) }),
      E("Texture", { parentKey = "IconOverlay", hidden = "true" }, { Size(37, 37), Anchors(At("CENTER")) }),
      E("Texture", { parentKey = "IconOverlay2", hidden = "true" }, { Size(37, 37), Anchors(At("CENTER")) }))),
  E("NormalTexture", { name = "$parentNormalTexture", parentKey = "NormalTexture", file = "Interface\\Buttons\\UI-Quickslot2" },
    { Size(64, 64), Anchors(At("CENTER", 0, -1)) }),
  E("PushedTexture", { parentKey = "PushedTexture", file = "Interface\\Buttons\\UI-Quickslot-Depress" }),
  E("HighlightTexture", { parentKey = "HighlightTexture", file = "Interface\\Buttons\\ButtonHilight-Square", alphaMode = "ADD" }),
}))

-- A bag slot (ContainerFrameItemButtonTemplate): quest bang, new-item glow, junk coin, cooldown...
Add(E("ItemButton", { name = "ContainerFrameItemButtonTemplate", inherits = "ItemButton", virtual = "true", hidden = "true" }, {
  Layers(
    Layer("OVERLAY",
      E("Texture", { name = "$parentIconQuestTexture", parentKey = "IconQuestTexture" }, { Size(37, 38), Anchors(At("TOP", 0, 0)) }),
      E("Texture", { parentKey = "UpgradeIcon", atlas = "bags-greenarrow", useAtlasSize = "true", hidden = "true" }, { Anchors(At("TOPLEFT")) }),
      E("Texture", { parentKey = "flash", alpha = "0", atlas = "bags-glow-flash", useAtlasSize = "true" }, { Anchors(At("CENTER")) }),
      E("Texture", { parentKey = "NewItemTexture", alpha = "0", atlas = "bags-glow-green", useAtlasSize = "true" }, { Anchors(At("CENTER")) }),
      E("Texture", { parentKey = "BattlepayItemTexture", file = "Interface\\Store\\store-item-highlight" }, { Size(64, 62), Anchors(At("CENTER")) }),
      E("Texture", { parentKey = "BagIndicator", file = "Interface\\Store\\store-item-highlight", hidden = "true" }, { Anchors(At("CENTER")) }),
      E("Texture", { parentKey = "ExtendedSlot", file = "Interface\\Buttons\\UI-Quickslot2", alpha = "0.5", hidden = "true" }, { Anchors(At("CENTER")) }),
      E("Texture", { parentKey = "JunkIcon", atlas = "bags-junkcoin", useAtlasSize = "true", hidden = "true" }, { Anchors(At("TOPLEFT", 1, 0)) }),
      E("Texture", { parentKey = "Highlight", file = "Interface\\Store\\store-item-highlight", hidden = "true" }, { Anchors(At("CENTER")) }),
      E("Texture", { parentKey = "EmptyBagIcon", setAllPoints = "true", hidden = "true" }))),
  Frames(E("Cooldown", { name = "$parentCooldown", parentKey = "Cooldown", inherits = "CooldownFrameTemplate" })),
  E("Animations", nil, {
    E("AnimationGroup", { parentKey = "newitemglowAnim" }, { E("Alpha") }),
    E("AnimationGroup", { parentKey = "flashAnim" }, { E("Alpha") }),
  }),
}))

-- A multi-line input with a border (InputScrollFrameTemplate, Shared/InputBox): its EditBox
-- (the scroll child), the CharCount label and the nine border pieces.
local border = {}
for _, p in ipairs({ { "TopLeftTex", "TOPLEFT", -5, 5 }, { "TopRightTex", "TOPRIGHT", 5, 5 }, { "BottomLeftTex", "BOTTOMLEFT", -5, -5 }, { "BottomRightTex", "BOTTOMRIGHT", 5, -5 } }) do
  border[#border + 1] = E("Texture", { parentKey = p[1], file = "Interface\\Common\\Common-Input-Border-" .. p[1]:gsub("Tex$", ""):gsub("%l+", ""):sub(1, 2) },
    { Size(8, 8), Anchors(At(p[2], p[3], p[4])) })
end
local function Between(key, file, a, aPoint, b, bPoint)
  return E("Texture", { parentKey = key, file = "Interface\\Common\\Common-Input-Border-" .. file },
    { Anchors(At("TOPLEFT", nil, nil, "$parent." .. a, aPoint), At("BOTTOMRIGHT", nil, nil, "$parent." .. b, bPoint)) })
end
border[#border + 1] = Between("TopTex", "T", "TopLeftTex", "TOPRIGHT", "TopRightTex", "BOTTOMLEFT")
border[#border + 1] = Between("BottomTex", "B", "BottomLeftTex", "TOPRIGHT", "BottomRightTex", "BOTTOMLEFT")
border[#border + 1] = Between("LeftTex", "L", "TopLeftTex", "BOTTOMLEFT", "BottomLeftTex", "TOPRIGHT")
border[#border + 1] = Between("RightTex", "R", "TopRightTex", "BOTTOMLEFT", "BottomRightTex", "TOPRIGHT")
border[#border + 1] = Between("MiddleTex", "M", "LeftTex", "TOPRIGHT", "RightTex", "BOTTOMLEFT")
Add(E("ScrollFrame", { name = "InputScrollFrameTemplate", virtual = "true" }, {
  E("KeyValues", nil, { E("KeyValue", { key = "maxLetters", value = "0", type = "number" }) }),
  Layers(Layer("BACKGROUND", unpack(border)),
    Layer("OVERLAY", E("FontString", { parentKey = "CharCount", inherits = "GameFontDisableLarge" }, { Anchors(At("BOTTOMRIGHT", -6, 0)) }))),
  E("ScrollChild", nil, {
    E("EditBox", { parentKey = "EditBox", multiLine = "true", autoFocus = "false" }, {
      Size(1, 1), Anchors(At("TOPLEFT")),
      E("Layers", nil, { Layer("BORDER", E("FontString", { parentKey = "Instructions", inherits = "GameFontNormalSmall", justifyH = "LEFT", justifyV = "TOP" },
        { Anchors(At("TOPLEFT")) })) }),
    }),
  }),
}))

-- The icon picker pop-up (IconSelectorPopupFrameTemplate): BorderBox with the selected icon, the
-- name box and Okay/Cancel; IconSelector (a ScrollBoxSelector, Blizzard's SelectorMixin).
Add(E("Frame", { name = "IconSelectorPopupFrameTemplate", mixin = "IconSelectorPopupFrameTemplateMixin", virtual = "true" }, {
  Size(525, 495),
  Layers(Layer("BACKGROUND", E("Texture", { parentKey = "BG", setAllPoints = "true" }))),
  Frames(
    E("Frame", { parentKey = "BorderBox", setAllPoints = "true" }, {
      Layers(Layer("OVERLAY",
        E("FontString", { parentKey = "EditBoxHeaderText", inherits = "GameFontHighlightSmall" }, { Anchors(At("TOPLEFT", 24, -21)) }),
        E("FontString", { parentKey = "IconSelectionText", inherits = "GameFontHighlightSmall" }, { Anchors(At("TOPLEFT", 24, -69)) }))),
      Frames(
        E("Frame", { parentKey = "SelectedIconArea" }, {
          Size(200, 40), Anchors(At("TOPRIGHT", -20, -20)),
          Frames(
            E("Button", { parentKey = "SelectedIconButton" }, { Size(36, 36), Anchors(At("LEFT")), E("NormalTexture", { parentKey = "Icon" }) }),
            E("Frame", { parentKey = "SelectedIconText" }, {
              Size(150, 30), Anchors(At("LEFT", 44, 0)),
              Layers(Layer("ARTWORK",
                E("FontString", { parentKey = "SelectedIconHeader", inherits = "GameFontNormalSmall" }, { Anchors(At("TOPLEFT")) }),
                E("FontString", { parentKey = "SelectedIconDescription", inherits = "GameFontHighlightSmall" }, { Anchors(At("BOTTOMLEFT")) }))),
            })),
        }),
        E("Frame", { parentKey = "IconDragArea", hidden = "true" }, { Size(200, 40), Anchors(At("CENTER")) }),
        E("EditBox", { parentKey = "IconSelectorEditBox", letters = "16", autoFocus = "false" }, { Size(182, 20), Anchors(At("TOPLEFT", 29, -35)) }),
        E("Button", { parentKey = "OkayButton", inherits = "UIPanelButtonTemplate" }, { Size(78, 22), Anchors(At("BOTTOMRIGHT", -94, 12)) }),
        E("Button", { parentKey = "CancelButton", inherits = "UIPanelButtonTemplate" }, { Size(78, 22), Anchors(At("BOTTOMRIGHT", -11, 12)) })),
    }),
    E("Frame", { parentKey = "IconSelector", mixin = "SelectorMixin, ScrollBoxSelectorMixin" }, {
      Anchors(At("TOPLEFT", 21, -87), At("BOTTOMRIGHT", -21, 36)),
      -- its grid list and bar (WowScrollBoxList / MinimalScrollBar from scrollbox.lua)
      Frames(
        E("Frame", { parentKey = "ScrollBox", inherits = "WowScrollBoxList" }, { Anchors(At("TOPLEFT"), At("BOTTOMRIGHT", -20, 0)) }),
        E("EventFrame", { parentKey = "ScrollBar", inherits = "MinimalScrollBar" }, {
          Anchors(At("TOPLEFT", 8, 0, "$parent.ScrollBox", "TOPRIGHT"), At("BOTTOMLEFT", 8, 0, "$parent.ScrollBox", "BOTTOMRIGHT")) })),
    })),
}))

-- A bottom tab (PanelTabButtonTemplate): Left/Middle/Right art, the Active and Highlight pieces,
-- and its label ($parentText, .Text).
do
  local function Piece(key, atlas, point, w, hidden)
    return E("Texture", { parentKey = key, atlas = atlas, hidden = hidden }, { Size(w or 35, 36), Anchors(At(point)) })
  end
  Add(E("Button", { name = "PanelTabButtonTemplate", virtual = "true" }, {
    Size(10, 32),
    Layers(
      Layer("BACKGROUND",
        Piece("LeftActive", "uiframe-activetab-left", "TOPLEFT", 35, "true"), Piece("RightActive", "uiframe-activetab-right", "TOPRIGHT", 37, "true"),
        E("Texture", { parentKey = "MiddleActive", atlas = "_uiframe-activetab-center", hidden = "true" },
          { Anchors(At("TOPLEFT", nil, nil, "$parent.LeftActive", "TOPRIGHT"), At("BOTTOMRIGHT", nil, nil, "$parent.RightActive", "BOTTOMLEFT")) }),
        Piece("Left", "uiframe-tab-left", "TOPLEFT", 35), Piece("Right", "uiframe-tab-right", "TOPRIGHT", 37),
        E("Texture", { parentKey = "Middle", atlas = "_uiframe-tab-center" },
          { Anchors(At("TOPLEFT", nil, nil, "$parent.Left", "TOPRIGHT"), At("BOTTOMRIGHT", nil, nil, "$parent.Right", "BOTTOMLEFT")) })),
      Layer("HIGHLIGHT",
        Piece("LeftHighlight", "uiframe-tab-left", "TOPLEFT", 35), Piece("RightHighlight", "uiframe-tab-right", "TOPRIGHT", 37),
        E("Texture", { parentKey = "MiddleHighlight", atlas = "_uiframe-tab-center" },
          { Anchors(At("TOPLEFT", nil, nil, "$parent.LeftHighlight", "TOPRIGHT"), At("BOTTOMRIGHT", nil, nil, "$parent.RightHighlight", "BOTTOMLEFT")) }))),
    E("ButtonText", { name = "$parentText", parentKey = "Text", inherits = "GameFontNormalSmall" }, { Anchors(At("CENTER", 0, 2)) }),
  }))
end

-- Money input (Blizzard_MoneyFrame): LargeMoneyInputFrameTemplate holds GoldBox, SilverBox and
-- CopperBox (LargeMoneyInputBoxTemplate, each with its coin Icon and Text); Blizzard's mixins run them.
Add(E("EditBox", { name = "LargeMoneyInputBoxTemplate", mixin = "LargeMoneyInputBoxMixin", autoFocus = "false", numeric = "true", letters = "2", virtual = "true" }, {
  Size(42, 20),
  Layers(Layer("OVERLAY",
    E("Texture", { parentKey = "Icon" }, { Size(13, 13), Anchors(At("RIGHT", -2, 0)) }),
    E("FontString", { parentKey = "Text", inherits = "GameFontNormal" }, { Anchors(At("RIGHT", -2, 0)) }))),
  E("Scripts", nil, { E("OnLoad", { method = "OnLoad" }), E("OnTextChanged", { method = "OnTextChanged" }) }),
}))
local function Coin(key, atlas, ...)
  return E("EditBox", { parentKey = key, inherits = "LargeMoneyInputBoxTemplate" }, {
    E("KeyValues", nil, { E("KeyValue", { key = "iconAtlas", value = atlas, type = "string" }) }), Anchors(...) })
end
Add(E("Frame", { name = "LargeMoneyInputFrameTemplate", mixin = "LargeMoneyInputFrameMixin", virtual = "true" }, {
  Size(176, 18),
  Frames(
    Coin("CopperBox", "coin-copper", At("RIGHT", 0, 0)),
    Coin("SilverBox", "coin-silver", At("RIGHT", -10, 0, "$parent.CopperBox", "LEFT")),
    E("EditBox", { parentKey = "GoldBox", inherits = "LargeMoneyInputBoxTemplate", letters = "7" }, {
      Size(80, 20),
      E("KeyValues", nil, { E("KeyValue", { key = "iconAtlas", value = "coin-gold", type = "string" }) }),
      Anchors(At("RIGHT", -10, 0, "$parent.SilverBox", "LEFT")) })),
  E("Scripts", nil, { E("OnLoad", { method = "OnLoad" }) }),
}))

-- Dropdown (Blizzard_SharedXML's UIDropDownMenuTemplate): the three art pieces, the label, icon and arrow button,
-- all reached by name ($parentLeft...), which is how AceGUI's dropdown lays them out.
do
  local function Piece(key, w, point, rel, relPoint, x, y)
    return E("Texture", { name = "$parent" .. key, parentKey = key, file = "Interface\\Glues\\CharacterCreate\\CharacterCreate-LabelFrame" },
      { Size(w, 64), Anchors(At(point, x, y, rel, relPoint)) })
  end
  Add(E("Frame", { name = "UIDropDownMenuTemplate", virtual = "true" }, {
    Size(40, 32),
    Layers(
      Layer("ARTWORK",
        Piece("Left", 25, "TOPLEFT", nil, nil, 0, 17),
        Piece("Middle", 115, "LEFT", "$parent.Left", "RIGHT"),
        Piece("Right", 25, "LEFT", "$parent.Middle", "RIGHT")),
      Layer("OVERLAY",
        E("Texture", { name = "$parentIcon", parentKey = "Icon", hidden = "true" }, { Size(16, 16), Anchors(At("LEFT", 25, 2)) }),
        E("FontString", { name = "$parentText", parentKey = "Text", inherits = "GameFontHighlightSmall", justifyH = "RIGHT" },
          { Size(0, 10), Anchors(At("RIGHT", -43, 2, "$parent.Right")) }))),
    Frames(E("Button", { name = "$parentButton", parentKey = "Button" }, { Size(24, 24), Anchors(At("TOPRIGHT", -16, -18, "$parent.Right")) })),
  }))
end

MockXmlLoad({ c = ui }, "Blizzard templates (stand-ins)")
