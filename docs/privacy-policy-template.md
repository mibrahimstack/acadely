# Privacy policy template for an Acadely deployment

> **This is a template, not legal advice.** It describes what this version of the Acadely code stores and does, so that the operator can publish an accurate policy. Replace everything in `[brackets]`, remove what doesn't apply, and have it reviewed for your jurisdiction (for example GDPR, FERPA or your institution's rules). If you change the code or the settings, update the policy.

---

# Privacy policy — [Service name]

Last updated: [date]

[Service name] ("we") is run by [operator name, address, contact email]. It helps students understand and plan their own assignments from Google Classroom. This policy explains what we store, why, and how you control it.

## What we collect
When you sign in with Google and use the service, we store:

- **Your Google profile:** name, email address and profile picture, to identify your account.
- **Google sign-in tokens**, encrypted (AES-256-GCM), so the service can sync in the background. We never see your Google password.
- **From Google Classroom** (read-only, only courses you're enrolled in as a student): course names, assignments that are published to you (title, instructions, due date, attachments' names and links, your submission state and, once returned, your grade and the maximum points), class materials and announcements.
- **Files you upload:** we extract and store their **text**. The original files are not kept.
- **Google Drive files you choose:** Google shows you an assignment's attached files and you pick which ones to share. We open only those, store their **text**, name and Drive file id, and don't keep the files. The permission is used once, at that moment, and is not stored.
- **Gmail (only if you turn it on):** we read messages from the last 30 days sent from your school's email domains. We **do not store message bodies**. For each message read we keep its id, sender address, date and the result (so it is not read twice); for a message that states a deadline we also keep the subject and the two short quotes that show it. You can turn this off and delete this data at any time.
- **What you create in the service:** assignment analyses, plans, checklist progress, assistant conversations, notification settings and dates you confirm.
- **Technical records:** sync history (kept 90 days), security and audit logs (kept 1 year), and a temporary rate-limit counter based on your IP address (not stored with your account).

We do not collect data about other students or teachers' private data.

## How we use it
Only to provide the service to you: show your assignments, analyze their instructions, build plans, answer your questions from your own course materials, and remind you of deadlines. We **do not** sell your data, show ads, or use your data to train AI models.

**AI processing** runs on [our own server / describe provider]. Your course content is not sent to a third-party AI service. [If you change OLLAMA_URL to an external provider, say so here.]

Use of information received from Google APIs follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including its Limited Use requirements.

## Who can see it
Only you, through your account. Our administrators can access the database to operate the service and only when needed [describe who]. Our hosting provider [name] stores the data on our behalf in [country/region].

## How long we keep it
Until you delete it, except: sync history 90 days, audit logs 1 year. Backups are kept for [30] days, so deleted data leaves the backups within that time.

## Your controls
In **Settings** you can:
- **Export** all your data as a JSON file.
- **Disconnect Google:** we revoke our access and delete the tokens; your stored assignments stay until you delete them.
- **Delete email data** or turn Gmail off.
- **Delete your account:** we revoke Google access and delete your data, vectors and files. A record that an account was deleted (without personal data) is kept.

You can also revoke access at any time at [myaccount.google.com/permissions](https://myaccount.google.com/permissions). [Add the rights that apply in your jurisdiction, for example access, correction, objection, complaint to a supervisory authority.]

## Security
Encrypted connections (HTTPS) only; Google tokens encrypted at rest; sign-in sessions in secure cookies; databases not reachable from the internet and protected by credentials; regular security testing. No system is perfectly secure; we will notify you of a breach affecting your data as required by law.

## Children
[State the minimum age and how you handle students under it, in line with your institution and local law.]

## Changes
We will post changes here and, for significant ones, tell you in the app.

## Contact
[Contact email / data protection officer]
