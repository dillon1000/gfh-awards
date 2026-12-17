import "./tooltip.css"

type Tippable<B> = { attrs: (attributes: Readonly<Record<string, string | undefined>>) => B }

/**
 * Puts a Frame UI tooltip on any element builder. The label shows on hover after a short wait,
 * and at once on keyboard focus.
 */
export const withTip = <B extends Tippable<B>>(
  builder: B,
  label: string | undefined,
  side: "top" | "bottom" | "left" | "right" = "top"
): B =>
  label === undefined || label === ""
    ? builder
    : builder.attrs({ "data-tip": label, "data-tip-side": side === "top" ? undefined : side })
