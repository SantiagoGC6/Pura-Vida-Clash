/** Pura Vida palette for the canvas. Mirrors the --pv-* tokens in styles/theme.css. */
export const PV = {
  cobalt: "#1f3bff",
  ink: "#0a1a4a",
  yellow: "#ffc61a",
  amber: "#f2a900",
  white: "#ffffff",
  lavender: "#dce3ff",
  periwinkle: "#a9bbff",
  sky: "#c9d3f2",
  error: "#d92d20",
} as const;

export const hex = (color: string) => parseInt(color.slice(1), 16);
