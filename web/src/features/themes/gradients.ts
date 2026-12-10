/**
 * Pre-made gradients for the Gradient wallpaper's second tab. Choosing one only
 * sets the background's colors, angle and type; nothing about them is stored.
 */
export interface PremadeGradient {
  id: string;
  label: string;
  color: string;
  gradientTo: string;
  gradientAngle: number;
  gradientType?: "radial";
}

export const PREMADE_GRADIENTS: readonly PremadeGradient[] = [
  { id: "peach", label: "Peach", color: "#fbc2eb", gradientTo: "#f9a8d4", gradientAngle: 160 },
  { id: "ember", label: "Ember", color: "#fb923c", gradientTo: "#e11d48", gradientAngle: 180 },
  { id: "meadow", label: "Meadow", color: "#bef264", gradientTo: "#16a34a", gradientAngle: 135 },
  { id: "citrus", label: "Citrus", color: "#fde047", gradientTo: "#84cc16", gradientAngle: 200 },
  { id: "dusk", label: "Dusk", color: "#4338ca", gradientTo: "#0f172a", gradientAngle: 160 },
  { id: "nebula", label: "Nebula", color: "#7c3aed", gradientTo: "#0b1020", gradientAngle: 180, gradientType: "radial" },
  { id: "lagoon", label: "Lagoon", color: "#22d3ee", gradientTo: "#1e3a8a", gradientAngle: 180, gradientType: "radial" },
  { id: "horizon", label: "Horizon", color: "#fdba74", gradientTo: "#7c3aed", gradientAngle: 0 },
  { id: "aurora", label: "Aurora", color: "#f87171", gradientTo: "#14b8a6", gradientAngle: 180, gradientType: "radial" },
];
