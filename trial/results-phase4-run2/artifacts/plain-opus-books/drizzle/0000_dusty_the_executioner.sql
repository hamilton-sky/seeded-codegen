CREATE TABLE "books" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" serial NOT NULL,
	"title" text NOT NULL,
	"author" text NOT NULL,
	"isbn" text NOT NULL,
	"price" double precision NOT NULL,
	CONSTRAINT "books_isbn_unique" UNIQUE("isbn")
);
