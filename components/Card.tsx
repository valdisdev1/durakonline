import { rankLabel, suitOf, SUIT_SYMBOL, type Card as CardCode, type CardBackColor } from "@/lib/durak";

export function Card({
  code,
  size = "md",
  onClick,
  selected,
  playable,
  dim,
  title,
}: {
  code: CardCode;
  size?: "sm" | "md" | "lg";
  onClick?: () => void;
  selected?: boolean;
  playable?: boolean;
  dim?: boolean;
  title?: string;
}) {
  const s = suitOf(code);
  const red = s === "H" || s === "D";
  const cls = [
    "card",
    `card-${size}`,
    red ? "red" : "black",
    selected && "selected",
    playable && "playable",
    dim && "dim",
    onClick && "clickable",
  ]
    .filter(Boolean)
    .join(" ");
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className={cls} onClick={onClick} title={title ?? `${rankLabel(code)}${SUIT_SYMBOL[s]}`} type={onClick ? "button" : undefined}>
      <span className="corner">
        {rankLabel(code)}
        <br />
        {SUIT_SYMBOL[s]}
      </span>
      <span className="pip">{SUIT_SYMBOL[s]}</span>
    </Tag>
  );
}

/** The face-up trump card lying sideways under the deck; rank and suit sit upright on the exposed end. */
export function TrumpCard({ code }: { code: CardCode }) {
  const s = suitOf(code);
  return (
    <div className={`card trump-card ${s === "H" || s === "D" ? "red" : "black"}`} title={`Trump: ${rankLabel(code)}${SUIT_SYMBOL[s]}`}>
      <span className="trump-face">
        <span className="trump-rank">{rankLabel(code)}</span>
        <span className="trump-suit">{SUIT_SYMBOL[s]}</span>
      </span>
    </div>
  );
}

export function CardBack({ size = "md", color = "red" }: { size?: "sm" | "md" | "lg"; color?: CardBackColor }) {
  return <div className={`card card-${size} back back-${color}`} />;
}

export function CardText({ code }: { code: CardCode }) {
  const s = suitOf(code);
  return (
    <span className={`cardtext ${s === "H" || s === "D" ? "red" : ""}`}>
      {rankLabel(code)}
      {SUIT_SYMBOL[s]}
    </span>
  );
}

export function SuitText({ suit }: { suit: "S" | "H" | "D" | "C" }) {
  return <span className={`cardtext ${suit === "H" || suit === "D" ? "red" : ""}`}>{SUIT_SYMBOL[suit]}</span>;
}
