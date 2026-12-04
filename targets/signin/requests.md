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
