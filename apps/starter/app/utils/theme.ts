import { blankSettings, contrast, readableOn } from "@mifanwy/commerce/sections"
import { site as siteType, type SiteData } from "@mifanwy/starter-sections"

/** Used until someone publishes the store settings. */
export const blankSite: SiteData = { id: "site", type: "site", settings: blankSettings(siteType.fields) as SiteData["settings"], blocks: [] }

const fonts = {
  clean: '"Instrument Sans Variable", system-ui, sans-serif',
  classic: '"Source Serif 4 Variable", Georgia, serif',
  friendly: '"Nunito Variable", system-ui, sans-serif',
}
const corners = { soft: "8px", square: "0px", round: "22px" }

/** Turns the seller's choices into the CSS variables that `assets/style.css` uses. */
export const theme = ({ accent, button, paper, corners: corner, font }: SiteData["settings"]) => {
  const onAccent = readableOn(accent)
  // On a band in the store colour, a button of nearly the same colour would vanish.
  const bandButton = contrast(button, accent) >= 3 ? button : onAccent
  return {
    "--accent": accent, "--on-accent": onAccent,
    "--button": button, "--on-button": readableOn(button, accent),
    "--band-button": bandButton, "--on-band-button": readableOn(bandButton, accent),
    "--paper": paper, "--ink": readableOn(paper, accent),
    "--corner": corners[corner], fontFamily: fonts[font],
  }
}
