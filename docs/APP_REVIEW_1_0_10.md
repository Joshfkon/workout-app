# HyperTrack 1.0 (10) review checklist

The December 11 review of build 9 on an iPad Air 11-inch (M3) used submission ID `7009c490-b0d2-47a9-8555-fed41c10c07f`. Verify both [privacy and consent](https://developer.apple.com/app-store/review/guidelines/#5.1.1) and [health information](https://developer.apple.com/app-store/review/guidelines/#1.4.1) before replying.

## Before submission

- [ ] Deploy the web changes with production configuration. Capacitor loads `NEXT_PUBLIC_APP_URL` or `https://www.hypertrack.app`. The bundled native shell only covers offline access. Confirm the signed-in review account sees the new More menu and opens the sources page. Use a normal install with postinstall scripts enabled so the pose runtime is served.
- [ ] On macOS, sync the iOS project with the intended production URL, verify signing, and archive version 1.0 build 10. Check the app, widget and Watch targets all use the same build number. Check that 10 is still available in App Store Connect.
- [ ] On a fresh iPad install, launch, background and resume. Opening the app and visiting More → You → Apple Health should leave the HealthKit sheet closed. Tap Continue to start the system request. Repeat with an account linked on another device. Check the Home card, manual sleep entry and step sync where available.
- [ ] Try sharing nothing, sharing selected data and changing it later in Health. Confirm manual tracking remains usable without another automatic prompt. A finished system sheet does not establish which read permissions were granted.
- [ ] Check More → You → Health and nutrition sources as the review account. Follow external links and return to the app. Expand Sources and methods on Train, nutrition, sleep and blood pressure. Check legibility in both iPad orientations.
- [ ] Check progress photos on iOS. Use three consented test images, try AI align, cancel and return to Originals. Verify signed image reads, local model loading and memory use in the actual webview.
- [ ] Verify the privacy disclosures and review credentials, upload the verified archive and select it for review.
- [ ] Check that the production privacy policy covers optional gym coordinates. Under Settings → Training → Gym equipment & locations, forget coordinates for a test gym and verify that its equipment and workouts remain.
- [ ] Check the deletion dialog under Settings → Account. Open Manage Apple subscriptions, return, and cancel the dialog. Check that the terms distinguish web billing from App Store billing and explain that the signup trial returns to Free.
- [ ] Confirm that the saved review notes still point to Continue and Health and nutrition sources and that App Store Connect shows build 10 for resubmission.

## Draft reply after verification

Thank you for reviewing HyperTrack. We addressed both issues in version 1.0 (10).

For guideline 5.1.1(iv), open More → You → Apple Health. Sharing is optional. The button that proceeds to the Apple Health permission sheet now reads “Continue”. Automatic sync does not present the permission sheet. Users can log sleep and steps manually.

For guideline 1.4.1, open More → You → Health and nutrition sources. This page links to 17 references covering resistance training, nutrition, recovery, blood pressure and body composition. Relevant screens also include expandable “Sources and methods” sections. We identify app estimates and explain their limitations.

Thank you for taking another look.
