# App Store Connect: what to answer

Checked against Apple's pages on 30 December 2026. Apple changes these forms often: if a question reads differently, trust the form.

## App information

| Field | Answer |
| --- | --- |
| Primary language | English (U.S.) |
| Primary category | Developer Tools |
| Secondary category | Productivity |
| SKU | `adar-mobile` (any text of yours, nobody sees it) |
| Content rights | No, it does not contain third-party content |
| Price | Your choice. The texts do not mention it |
| Made for Kids | No |

## App Privacy

**Do you or your third-party partners collect data from this app?** No, we do not collect data from this app.

Why: Apple calls it collecting when data leaves the device in a way that lets you or a partner read it for longer than the request needs. The app only talks to the user's own Mac. On iPhone and iPad the QR code is read with Apple's own camera framework, with no outside library.

## Age rating

In the order of the form. The result is 16+, only because of web access.

| Step | Question | Answer |
| --- | --- | --- |
| In-App Controls | Parental Controls, Age Assurance | No |
| Capabilities | Unrestricted Web Access | **Yes** |
| Capabilities | User-Generated Content, Social Media, Messaging and Chat, Shared Location, Advertising | No |
| Mature Themes | Profanity or Crude Humor; Horror/Fear Themes; Alcohol, Tobacco, or Drug Use or References | None |
| Mature Themes | Dating and Relationships | No |
| Medical or Wellness | Medical or Treatment Information | None |
| Medical or Wellness | Health or Wellness Topics | No |
| Sexuality or Nudity | Every question | None |
| Violence | Every question, Guns or Other Weapons too | None |
| Chance-Based Activities | Simulated Gambling, Contests | None |
| Chance-Based Activities | Gambling, Loot Boxes | No |
| Additional Information | Age Categories and Override | Not Applicable |
| Additional Information | Age Suitability URL | Leave it empty |

**Web access.** Apple asks whether users can navigate to any web page within the app. There is no address field, but any HTTPS link in a terminal, a document or a pull request opens in the app, and a page can lead to another site after a confirmation.

**Pull request comments.** They are written in the user's own Git service, and Adar does not spread them to its users. That is why user-generated content and messaging are No. If a reviewer sees it otherwise, change those answers: the rating does not go up, but Apple may then ask for ways to report and block.

## Export compliance

The app uses only the encryption of the system (HTTPS and WSS), which is normally exempt. To avoid the question on every upload, add `ITSAppUsesNonExemptEncryption = false` to the app's Info.plist once you agree with that reading.

## Trader status (European Union)

Apple asks every developer whether they are a trader under the Digital Services Act. A trader's address, phone and email are shown on the store page in the EU. Only you can answer this one.

## Permission texts already in the app

| Permission | Text |
| --- | --- |
| Camera | Scan the QR code shown in Adar on your Mac. |
| Photos | Choose the image you want to attach for the agent. |
| Face ID | Unlock Adar to access your Mac. |
| Local network | Adar uses your private network to connect to the Mac you link. |
