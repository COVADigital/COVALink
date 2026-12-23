import { encode } from "uqr";
import { SOURCE_PARAM } from "@/features/analytics/paths";

/**
 * A small QR code of the page's address in the corner of the wide public page, so a visitor on a computer can open it on
 * their phone. Drawn inline from the code's modules (no image request, nothing for the content policy to allow). CSS shows it
 * on wide screens only; it is never part of the editor preview. Scans are reported with the `qr` source.
 */
export function ViewOnMobile({ url }: { url: string }) {
  const target = new URL(url);
  target.searchParams.set(SOURCE_PARAM, "qr");
  const { data, size } = encode(target.toString(), { ecc: "M", border: 0 });
  const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
  return (
    <aside className="pp-qr" aria-label="View on mobile">
      <p aria-hidden="true">View on mobile</p>
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code of this page's address" shapeRendering="crispEdges">
        <path d={path} />
      </svg>
    </aside>
  );
}
