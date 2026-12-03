# Zone Finder — Play Store listing package

Developer account: **Organization — TrueFix RTK LLC**
App name (30 chars max): `Zone Finder`
Package: `com.zonefinder.app`
Contact email: brandon@truefixrtk.com
Privacy policy URL: https://bwsaxon.github.io/zone-finder/privacy.html
Category: Tools
Ads: none · In-app purchases: none

## Short description (80 chars max)

Find your State Plane zone, EPSG codes & geoid heights from GPS or search.

## Full description

Standing on a job site and need to know which State Plane zone you're in? Zone Finder answers it in one tap.

Tap “Use my location” and Zone Finder shows you:
• Your State Plane coordinate zone
• The EPSG codes you need for your data collector and CAD/GIS software
• Geoid heights for NAVD88 (GEOID18) and the new NAPGD2022 (GEOID2022)
• Nearby zones and a warning when you're close to a zone boundary

No signal? No problem. The zone boundaries and geoid grids are built into the app, so GPS lookups work in the field without a connection. You can also search by address or city, or type coordinates directly.

Built by a surveyor, for surveyors — no accounts, no ads, no tracking. Your location is processed on your phone; the only exception is the modernized SPCS2022 lookup, which sends your point to NGS's public map service to identify the zone.

## Assets status

- App icon (512×512): ready — www/icons/icon-512.png
- Feature graphic (1024×500): ready — play-store-assets/feature-graphic.png
- Phone screenshots (min 2): TODO — capture from the installed app

## Play Console declarations (prepared answers)

- **Data safety:** No data collected by the developer, no data sold. Location is processed on-device for app functionality. Address searches are sent to OpenStreetMap Nominatim for geocoding, and the modernized (SPCS2022) lookup sends the point's coordinates to NGS's ArcGIS Online service to identify the zone.
- **Privacy policy:** https://bwsaxon.github.io/zone-finder/privacy.html
- **Content rating:** Utility app, no objectionable content — expect "Everyone."
- **Target audience:** 18+ (professional tool; avoids children's-policy requirements).
- **App access:** All functionality available without sign-in.
- **Ads declaration:** No ads.
- **Government apps:** No. **Health:** No. **News:** No.

## Remaining steps

1. D-U-N-S number for TrueFix RTK LLC (free from Dun & Bradstreet) — Brandon applies; Play verifies the org against it.
2. Play Developer account registration as an organization ($25 to Google) + identity/org verification.
3. Create the app in Play Console, upload the signed AAB from GitHub Actions, paste in this listing, submit for review.
