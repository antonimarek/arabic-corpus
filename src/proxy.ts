import { type NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  try {
    return await updateSession(request);
  } catch {
    // Missing env during first setup — send the user to a setup page.
    if (!request.nextUrl.pathname.startsWith("/setup")) {
      const url = request.nextUrl.clone();
      url.pathname = "/setup";
      const { NextResponse } = await import("next/server");
      return NextResponse.redirect(url);
    }
    const { NextResponse } = await import("next/server");
    return NextResponse.next({ request });
  }
}

export const config = {
  matcher: [
    // iOS fetches the manifest and icons without cookies, so a login redirect
    // here would cost the home screen app its name and icon.
    // The keep-warm cron has no login, and Vercel crons don't follow redirects.
    "/((?!api/keep-warm|_next/static|_next/image|favicon.ico|manifest.webmanifest|apple-icon|app-icon|start-image|sw.js|offline.html|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
