import { ImageResponse } from "next/og";

import { START_IMAGES } from "@/lib/start-images";

export const dynamicParams = false;

export function generateStaticParams() {
  return START_IMAGES.map(({ name }) => ({ name }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  const { width, height, color } = START_IMAGES.find((image) => image.name === name)!;
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", background: color }} />,
    { width, height },
  );
}
