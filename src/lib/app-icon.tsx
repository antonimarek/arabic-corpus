import { ImageResponse } from "next/og";

// ع from Amiri Bold (SIL Open Font License), centred on 0,0.
const AYN =
  "M-16.54 34.31Q-7.89 37.33 3.9 37.7Q15.68 38.06 30.49 35.56Q35.18 34.62 35.28 35.88Q35.49 37.65 32.57 39.21L19.02 47.24Q17.24 48.28 14.69 48.91Q12.13 49.53 8.8 49.74Q2.02 50.16 -3.51 49.9Q-9.03 49.64 -13.41 48.6Q-38.96 42.13 -34.68 11.48Q-32.49 -4.27 -22.8 -16.57Q-33.95 -21.58 -33.33 -26.48Q-31.56 -41.08 -20.29 -48.69Q-16.12 -51.5 -10.7 -48.27Q-6.84 -45.98 -4.86 -43.16Q-4.13 -42.02 -4.44 -41.08Q-4.76 -40.14 -7.36 -40.76Q-18.73 -43.06 -28.22 -32.21Q-20.61 -26.06 -11.43 -26.69Q-10.18 -26.9 -7.26 -28.67Q-2.78 -31.59 0.25 -33.52Q3.27 -35.45 4.94 -36.39Q9.84 -39.2 8.9 -35.34L5.67 -27.42Q5.04 -25.96 3.69 -25.23Q-3.92 -21.79 -14.56 -14.07Q-29.16 -3.64 -30.72 12.83Q-32.29 28.78 -16.54 34.31Z";

// Eight-pointed star, radius 100, centred on 0,0.
const STAR =
  "M100.00 0.00L70.71 29.29L70.71 70.71L29.29 70.71L0.00 100.00L-29.29 70.71L-70.71 70.71L-70.71 29.29L-100.00 0.00L-70.71 -29.29L-70.71 -70.71L-29.29 -70.71L-0.00 -100.00L29.29 -70.71L70.71 -70.71L70.71 -29.29Z";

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
