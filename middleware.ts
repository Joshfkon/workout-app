import { type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - opengraph-image (OG image generation)
     * - twitter-image (Twitter card image)
     * - api/og (OG image API routes)
     * - exercise-demos/ (exercise demo images)
     * - pose/ (static pose model and WebAssembly runtime)
     * - manifest.json (PWA manifest)
     * - sw.js (service worker)
     * Feel free to modify this pattern to include more paths.
     */
    '/((?!_next/static|_next/image|favicon.ico|manifest\\.json|sw\\.js|opengraph-image|twitter-image|api/og|exercise-demos|pose/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};

