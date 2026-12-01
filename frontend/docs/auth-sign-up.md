# Sign-up and password reset: what the owner sets in Supabase

**Never run on a real project.** The pages are tested against a stand-in for `@supabase/auth-js` 2.119.0 only. Nothing below has been tried on Supabase, with a real email, or in a browser. Do the checks at the end before anyone relies on it.

## How it works

- Pages: `/sign-up`, `/sign-up/confirm` (opened by the confirmation email), `/reset-password`, `/reset-password/new` (opened by the reset email). `/sign-in` links to the first and third.
- Email links use **PKCE**: the link carries a one-time `?code=...`, never a token. The page reads it once, removes it from the address bar and history (`history.replaceState`, no new entry), and exchanges it once. The library's own storage (`scribe-auth` and its code verifier) is the only place anything is kept. The library does not read the address itself (`detectSessionInUrl: false`).
- The link must be opened **in the same browser** that asked for it, because the PKCE verifier is kept there. In another browser or on another device it fails and the page says the link has expired or was used; the person asks again.
- After confirming an email, and after saving a new password, the page ends the local session and sends the person to `/sign-in` ("sign in again"). The password you set is the only way in.
- Sign-up and reset requests give the same answer whether or not the address has an account. Sign-up needs **Confirm email ON** for this to hold (see 3).
- Return paths go through `safeReturnPath`: only `/app` and `/app/...`. Our own callback address is built from the page's own origin.
- Age: the page says SCRIBE is not yet for students under 18 unless their school has made an arrangement, and that it does not ask age. It collects no age. There are no terms to accept, because no terms text exists (docs/m12-plan.md: owner's decision pending).

## Recovery safety rules (in the code)

- A new password is accepted without the old one only in the session this tab made from a recovery link: a `scribe-recovery` flag in sessionStorage (user id and time; cleared after 15 minutes, after saving and on sign-out) AND an access token whose `amr` claim shows `recovery` or `otp`. The code checks `amr` by decoding the token only. **The method name GoTrue puts there for a PKCE recovery has not been checked on a real project**; if it is neither `recovery` nor `otp`, recovery will refuse everyone, and the fix is one line in `amrMethods` use in `lib/auth/supabase-provider.ts`. The tab flag is the guard that does not depend on that name. An ordinary signed-in session cannot open the form or call `updatePassword`.
- Saving ends every session of the account (`signOut` scope `global`), then this browser locally even if that call fails; if it fails the sign-in page says other devices may still be signed in.
- Opening a confirmation or recovery link while another account is signed in here ends that session first, clears drafts, and the page says so without showing either address.

## Steps in the Supabase dashboard (Authentication)

1. **URL Configuration > Site URL**: the public address of this frontend, `https://<your-domain>` (no trailing slash).
2. **URL Configuration > Redirect URLs**: add exactly
   - `https://<your-domain>/sign-up/confirm`
   - `https://<your-domain>/reset-password/new`
   - Our links may carry `?next=/app/...`. Supabase matches an exact address strictly, so a link with `?next=` may be refused and fall back to the Site URL. If a real test shows that, add `https://<your-domain>/sign-up/confirm**` and `https://<your-domain>/reset-password/new**` instead (a wildcard only on those two paths).
   - For local work only: `http://localhost:3000/sign-up/confirm` and `http://localhost:3000/reset-password/new`. Remove them in production. Do not add a wildcard for the whole domain.
3. **Sign In / Providers > Email**: Enable the Email provider, turn **Confirm email ON**, and leave **Enable sign ups** ON (turning it off makes the sign-up page say that new accounts cannot be created). With Confirm email OFF, a sign-up returns a session at once and the "check your email" message would be false, so keep it ON. Turn **Secure email change** ON. Do not turn on anonymous sign-ins.
4. **Sign In / Providers > Email > Minimum password length**: set **8** (the pages say at least 8; Supabase's default is 6, and the pages check 8 themselves, but the server must agree). Leave "Password requirements" without forced character classes (the pages do not describe any). Turn on **Prevent use of leaked passwords** if your plan has it (Pro and above); the page then shows "not accepted" next to the password.
5. **Emails > Templates** (Confirm signup, Reset password): the default link is `{{ .ConfirmationURL }}`, which works with PKCE and our redirect addresses. Check that it is not replaced by a template using `{{ .Token }}` or `#access_token`. Write the template text in your own words and say what SCRIBE is.
6. **Emails > SMTP Settings**: the built-in mail service is for testing only and is limited to a few messages an hour. Set your own SMTP provider before real use, or sign-up will answer "too many attempts".
7. **Rate Limits**: check the per-hour email limit (sign-up/reset/resend messages), the sign-in/sign-up limit per 5 minutes per IP, and the 60-second minimum between messages to one address (`Minimum interval per user`; the page's "send again" wait is also 60 seconds, so keep these equal or the page may allow a resend the server refuses; it then says "too many attempts"). Set numbers you can defend and write them down.
8. **Sessions / JWT**: the recovery link lives as long as **Email OTP expiration** (Authentication > Providers > Email, "Email OTP Expiration"): choose 900 to 3600 seconds. The pages tell people the link works once and for a short time.
9. **Secure password change** (Authentication > Sign In / Providers > Email, "Secure password change"; on some plans only): recommended. It asks for a recent sign-in (or the old password) before a password is changed. NOT verified: whether it applies to the recovery session, and what error it gives there. If it blocks recovery, the page shows "not available right now"; check this on a real project before turning it on.
10. **Attack protection**: turn on CAPTCHA only after the frontend supports it. It does not yet, so leave it off, or sign-up will fail with an unclear message.

## Checks to do on a real project (not done)

1. Sign up with a new address: "check your email" appears; the email arrives; the link opens `/sign-up/confirm`; the address bar shows no `code` after load; "Sign in" works.
2. Sign up again with that same address: the page shows the same "check your email" text, and no second account appears.
3. Reset: unknown address gives the same text as a known one; the link opens `/reset-password/new`; a new password is saved; the old password fails; the new works.
4. Open the same email link twice: the second time says expired or already used.
5. Wait past the OTP expiry, then open it: says expired.
6. Open the link in another browser: says expired or used (PKCE verifier is per browser).
7. Open DevTools > Application > Storage and Network: the only token is the library's own in `scribe-auth`; the URL of the exchange request has no password.
8. A password under 8 characters shows the field error without any request; a leaked password (if enabled) shows "not accepted".
9. Send the message again before 60 seconds: the button is disabled and counts down.
10. Use a screen reader, keyboard only, zoom 200% and a 360 px wide window on all four pages.
