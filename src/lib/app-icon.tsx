import { ImageResponse } from "next/og";

import { AYN, STAR } from "@/lib/icon-shapes";

const TILES = [-256, 0, 256]
  .flatMap((x) => [-256, 0, 256].map((y) => [x, y]))
  .map(
    ([x, y]) =>
      `<path transform="translate(${x} ${y}) scale(1.28)" d="${STAR}"/>`,
  )
  .join("");

/** The Damascene star from the Today screen, full bleed for iOS. */
const APP_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-256 -256 512 512">
<defs>
<linearGradient id="green" x1="0" y1="0" x2="0.5" y2="1"><stop offset="0" stop-color="#15897a"/><stop offset="1" stop-color="#07382f"/></linearGradient>
<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f8e0a2"/><stop offset="0.5" stop-color="#dba94e"/><stop offset="1" stop-color="#b9812f"/></linearGradient>
<linearGradient id="cream" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#f3e3c0"/></linearGradient>
</defs>
<rect x="-256" y="-256" width="512" height="512" fill="url(#green)"/>
<g transform="translate(128 128)" fill="none" stroke="#f8e0a2" stroke-opacity="0.16" stroke-width="2">${TILES}</g>
<path transform="scale(2.14)" d="${STAR}" fill="url(#gold)"/>
<path transform="scale(1.97)" d="${STAR}" fill="url(#cream)"/>
<path transform="translate(2 0) scale(2.5)" d="${AYN}" fill="#0a4f45" stroke="#0a4f45" stroke-width="2.4" stroke-linejoin="round"/>
</svg>`;

export function renderAppIcon(size: number) {
  const src = `data:image/svg+xml;base64,${Buffer.from(APP_ICON).toString("base64")}`;
  return new ImageResponse(
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} width={size} height={size} alt="" />,
    { width: size, height: size },
  );
}
