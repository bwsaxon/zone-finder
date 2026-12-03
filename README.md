# Zone Finder

Find the State Plane zone, EPSG codes, and geoid heights for where you're standing, or for any address, city, or lat/long in the United States.

It runs two ways from this one repo:

- **Web app** on GitHub Pages. Open it in Chrome on any phone and use "Add to Home screen". It works offline after the first visit.
- **Android app** (APK) built automatically by GitHub Actions.

## What it shows

- State Plane (SPCS 83) zone name and FIPS code, with a small map of the zone
- EPSG codes for NAD83(2011) and NAD83, in meters and the state's foot unit (tap to copy)
- Northing and easting in the zone's grid units, plus convergence and point scale factor (k), and, with an ellipsoid height, height factor, combined factor and linear distortion
- A warning when you're near a zone line
- A toggle between the current system (NAD83 + NAVD88) and the modernized beta system (NATRF2022 + NAPGD2022)
- A unit toggle for northing/easting, geoid height, ellipsoid height and elevation: US survey feet, meters or international feet for NAD83 + NAVD88, defaulting to the state's defined unit (taken from the EPSG definitions for the zone) and marked "State unit"; a different choice is remembered for that state; meters, US survey feet or international feet (default) for NATRF2022 + NAPGD2022. The choice is remembered for each system.
- Modernized mode map: the selected SPCS2022 zone's outline from NGS (shaded), with the other zones of the same layer in that state dashed. Outlines are cached on the phone after the first view.
- A disclaimer at the bottom of the results
- Modernized mode, horizontal: SPCS2022 zone picker for your state (statewide, multizone and special-use zones), northing and easting in international feet and meters, convergence, point scale factor, and, with an ellipsoid height, height factor, combined factor and linear distortion
- Vertical:
  - **NAVD88 / GEOID18** (GEOID12B in Alaska): NAVD88 EPSG codes, compound codes, geoid height in meters and US survey feet, and NAVD88 elevation from an ellipsoid height you enter
  - **NAPGD2022 / GEOID2022 (beta)**: geoid height, change from GEOID18, and NAPGD2022 elevation in international feet and meters

## Put it on GitHub

1. Create a new repository on GitHub (for example `zone-finder`).
2. Upload everything in this folder, keeping the folder structure. The `.github` folder is hidden on some computers; make sure it's included.
   - With Git installed:
     ```
     git init
     git add .
     git commit -m "Zone Finder"
     git branch -M main
     git remote add origin https://github.com/YOUR-USERNAME/zone-finder.git
     git push -u origin main
     ```
3. Turn on GitHub Pages: in the repo, go to **Settings → Pages**, and under **Build and deployment** set **Source** to **GitHub Actions**.
4. Go to the **Actions** tab. Two workflows run on every push to `main`:
   - **Deploy web app to GitHub Pages** publishes the web app at `https://YOUR-USERNAME.github.io/zone-finder/`.
   - **Build Android APK** builds the Android app.

## Install the Android app

1. Open the **Actions** tab, click the latest **Build Android APK** run, and download **zone-finder-debug-apk** under **Artifacts**.
2. Unzip it to get `app-debug.apk`, copy it to your phone, and open it. Android will ask you to allow installs from that source.
3. Allow location when the app asks.

This is a debug build, which is fine for your own phones and your crew. To publish on Google Play you'd need a signed release build and a Play developer account.

## Change the app ID

The Android app ID is `com.zonefinder.app`. If you want your own (for example `com.yourcompany.zonefinder`), change `appId` in `capacitor.config.json`, delete the `android` folder, and run:

```
npm install
npx cap add android
```

Then re-apply the location permissions in `android/app/src/main/AndroidManifest.xml` (the three lines after the INTERNET permission) and the launcher icons in `android/app/src/main/res/`.

## Run it on your computer

```
npm run serve
```

Then open http://localhost:8080. Location works on localhost in most browsers.

## Updating

- Edit files in `www/`. After any change, bump `VERSION` in `www/sw.js` so phones pick up the new files instead of the cached ones.
- Push to `main`. Both workflows rebuild automatically.

## Accuracy and limits

- Zone outlines are generalized, so points near a zone line get a warning to confirm the county.
- In modernized mode the app asks NGS's public SPCS2022 zone layers on ArcGIS Online which zones contain your point (statewide, multizone complete, multizone partial and special-use) and picks the full-coverage multizone zone by default; the others are listed first in the zone picker. This sends the point's coordinates to ArcGIS Online and needs a connection. Offline, it falls back to the statewide zone (or the SPCS 83 match in CA, GA, LA, MS, NV, NM, NY, TX, VA, WA, WY) and you pick from the list. Your pick is remembered per state.
- SPCS2022 oblique Mercator zones use the centered, rectified form (grid north equals geodetic north at the center origin), per the NGS SPCS2022 procedures. Check a point against NGS NCAT before relying on them.
- The phone position is treated as NATRF2022 in modernized mode; it differs by roughly 0.1 to 0.2 m from plate motion since 2020.
- Phone GPS heights are usually off by 5 m or more and are WGS 84, not NAD83 or ITRF2020. Elevations are only as good as the ellipsoid height you enter.
- Geoid grids are thinned from the NGS models and match them within a few centimeters (95% of points).
- GEOID2022 here is the beta static model (SGEOID2022 v0a, epoch 2020.0) without its small time-dependent part. NAPGD2022 is not yet official; NAVD88 with GEOID18 remains the official system.
- Address search uses OpenStreetMap's Nominatim service, which allows light use only (about one search per second). Coordinates and GPS work without internet once the app has loaded.
- Not for setting control.

## Data sources and credits

- **State Plane zone outlines**: `StatePlaneZoneNAD83_WKTIndex.geojson` from github.com/bhickson/StatePlaneWKTIndex, derived from the USGS/Esri NAD83 State Plane zones layer. That repo doesn't state a license; check with its author before any commercial distribution.
- **EPSG codes and projection parameters**: EPSG Geodetic Parameter Dataset, via PROJ.
- **GEOID18 and GEOID12B**: NOAA National Geodetic Survey, via the PROJ-data grid collection.
- **SPCS2022 zone boundaries (beta)**: NOAA National Geodetic Survey ArcGIS Online feature layers (services2.arcgis.com/C8EMgrsFcRFL6LrL), queried live.
- **SPCS2022 zone definitions (beta)**: NOAA National Geodetic Survey, SPCS2022 Zone Definitions table, last updated 6/1/2026.
- **GEOID2022 (beta)**: NOAA National Geodetic Survey, SGEOID2022_NA_N_beta_v0a.
- **proj4js** 2.9.0 (MIT license), in `www/vendor/`.
- **Barlow fonts** (SIL Open Font License), in `www/fonts/`.
- **Geocoding**: © OpenStreetMap contributors, via Nominatim.
- **Android wrapper**: Capacitor 8.6.2.
