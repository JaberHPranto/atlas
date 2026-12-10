/**
 * Draws Mermaid diagrams, in Atlas's colours. Mermaid is large, so this
 * module is loaded only when a note has a diagram.
 */
import mermaid from "mermaid";

let count = 0;

/** Atlas's colour tokens, read now so the diagram follows the theme. */
function tokens() {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    text: token("--text"),
    muted: token("--text-muted"),
    raised: token("--raised"),
    panel: token("--panel"),
    line: token("--line-strong"),
    aqua: token("--aqua"),
    soft: token("--soft-aqua"),
    butter: token("--butter"),
    font: token("--font-body"),
  };
}

/**
 * The diagram `source` describes, as SVG markup. Throws Mermaid's message
 * when the source has a mistake. "strict" keeps clicks and HTML in labels
 * out, and the SVG is sanitised.
 */
export async function renderMermaid(
  source: string,
  dark: boolean
): Promise<string> {
  const t = tokens();
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    fontFamily: t.font,
    themeVariables: {
      darkMode: dark,
      background: "transparent",
      fontFamily: t.font,
      fontSize: "14px",
      primaryColor: t.raised,
      primaryTextColor: t.text,
      primaryBorderColor: t.aqua,
      secondaryColor: t.panel,
      tertiaryColor: t.panel,
      lineColor: t.muted,
      textColor: t.text,
      noteBkgColor: t.butter,
      noteTextColor: "#181a20",
      clusterBkg: t.panel,
      clusterBorder: t.line,
      edgeLabelBackground: t.panel,
      actorBkg: t.raised,
      actorBorder: t.aqua,
      actorTextColor: t.text,
      signalColor: t.muted,
      signalTextColor: t.text,
    },
  });
  count += 1;
  const { svg } = await mermaid.render(`atlas-mermaid-${count}`, source);
  return svg;
}
