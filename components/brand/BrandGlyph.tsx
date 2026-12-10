/**
 * The HyperTrack mark: a dumbbell seen side-on that doubles as an "H". Same
 * geometry as the app icon (ios/App/App/Assets.xcassets/AppIcon), scaled to a
 * 24-unit box. Fills with currentColor; size it with className like any icon.
 */
export function BrandGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="2.6" y="5.5" width="2.6" height="13" rx="0.8" />
      <rect x="5.9" y="7.3" width="1.9" height="9.4" rx="0.7" />
      <rect x="18.8" y="5.5" width="2.6" height="13" rx="0.8" />
      <rect x="16.2" y="7.3" width="1.9" height="9.4" rx="0.7" />
      <rect x="7.8" y="10.8" width="8.4" height="2.4" rx="0.6" />
    </svg>
  );
}
