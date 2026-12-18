/** Colour themes. The colours themselves live in globals.css under [data-theme="…"]. */
export const THEMES = [
  { id: "midnight", label: "Midnight", swatch: ["#161d2e", "#24508f", "#5cc8ff"] },
  { id: "forest", label: "Forest", swatch: ["#17221c", "#1f6b45", "#e3b341"] },
  { id: "burgundy", label: "Burgundy", swatch: ["#26161c", "#8a2b42", "#f0b35a"] },
  { id: "violet", label: "Violet", swatch: ["#1d1730", "#5a3b9c", "#f58ad0"] },
  { id: "sand", label: "Sand (light)", swatch: ["#fffaf1", "#3f8f86", "#b4551f"] },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export const DEFAULT_THEME: ThemeId = "midnight";
export const THEME_KEY = "durak.theme";

/** Runs in <head> before the first paint, so a saved theme never flashes the default one. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(${JSON.stringify(
  THEMES.map((t) => t.id),
)}.indexOf(t)>=0)document.documentElement.dataset.theme=t}catch(e){}`;
