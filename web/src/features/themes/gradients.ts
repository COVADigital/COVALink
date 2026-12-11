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
  { id: "ember", label: "Ember", color: "#fb923c", gradientTo: "#f43f5e", gradientAngle: 180 },
  { id: "meadow", label: "Meadow", color: "#bef264", gradientTo: "#16a34a", gradientAngle: 135 },
  { id: "citrus", label: "Citrus", color: "#fde047", gradientTo: "#84cc16", gradientAngle: 200 },
  { id: "dusk", label: "Dusk", color: "#3730a3", gradientTo: "#0f172a", gradientAngle: 160 },
  { id: "nebula", label: "Nebula", color: "#5b21b6", gradientTo: "#0b1020", gradientAngle: 180, gradientType: "radial" },
  { id: "lagoon", label: "Lagoon", color: "#164e63", gradientTo: "#172554", gradientAngle: 180, gradientType: "radial" },
  { id: "horizon", label: "Horizon", color: "#fdba74", gradientTo: "#c084fc", gradientAngle: 0 },
  { id: "aurora", label: "Aurora", color: "#f87171", gradientTo: "#14b8a6", gradientAngle: 180, gradientType: "radial" },
];
