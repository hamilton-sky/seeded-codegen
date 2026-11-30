# RealWorld (Conduit): requests

No spec or workflow exists for this target yet. It is written for a later phase.

I need the backend of Conduit, the public RealWorld demo app: a small blogging site like Medium. It must
follow the public RealWorld API spec, and the official RealWorld API test suite is the judge.

- People can sign up, log in, see their own profile and change it.
- People can look at anyone's profile and follow or unfollow them.
- People can write articles with a title, a description, a body and tags, then change or delete their own
  articles.
- Anyone can list articles, newest first, and narrow the list by tag, by author or by who favourited them.
  A logged-in person also gets a feed of articles by the people they follow.
- People can favourite and unfavourite an article, and each article shows how many favourites it has.
- People can comment on an article and delete their own comments.
- Anyone can list all the tags in use.
