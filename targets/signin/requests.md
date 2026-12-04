# Team notes with real sign-in: requests

We are a small team and want a place to keep notes that is not a shared spreadsheet. People should sign in for real:
with their email and a password they choose, or with their Google account ("Continue with Google"). Nobody should have
to ask an admin for an account.

Anyone, signed in or not, can look at the list of topics. Notes are private: a signed-in person can write a note (a
title and the text, on one of the topics), and sees and changes only their own notes. Everyone who signs up is a
member. Editors are the people who look after the topics and the notes: only an editor adds, renames or removes a
topic, and an editor can read and remove any note. Nobody but the writer changes a note.

Asking the app to act "as somebody" by sending a name in a header must not work: either you are signed in or you are
nobody. There must be a way to sign out, and the page shows who is signed in.

The people who run the app set it up themselves: the secret, where it lives on the web, and the Google client they
create. If something it needs is missing the app must say what and refuse to start, not start half working.

## What the app answers

The app is also called directly, not only through its pages.

- A topic is at `/topics` with a `name` (one topic per name). A note is at `/notes` with a `title`, an optional `text`,
  the `topicId` it is on and an `authorId`, the person who wrote it, which the server sets from who is signed in and
  ignores in what is sent. Every row has an `id`. A failure has an `error` that says why in a sentence.
- Success is 200, or 201 when something is made and 204 when something is removed. 400 is something wrong in what was
  sent (a missing field, a password that is too short), 401 is "sign in first", 403 is "you may not do this", and 404
  is a note you may not see: it is as if it did not exist.
- People sign in, sign up and sign out at `/api/auth` (the sign-in page is at `/ui/sign-in`). Signing in with Google
  starts with a `url` the browser is sent to, and ends with a 302 back to the app, signed in.
