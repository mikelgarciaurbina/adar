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

| Question | Answer |
| --- | --- |
| Parental controls, age assurance | No |
| Unrestricted web access | No. A page opens only from a link in the user's terminal and stays on that site |
| User-generated content | No. The app has no public or social space. Pull request comments go to the user's own repositories |
| Social media | No |
| Messaging and chat | No |
| Advertising | No |
| Shared location | No |
| Every question about violence, sex, drugs, gambling, medical topics, contests | None |

If a reviewer sees pull request comments as user-generated content, change that answer and submit again: it is the only one open to interpretation.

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
