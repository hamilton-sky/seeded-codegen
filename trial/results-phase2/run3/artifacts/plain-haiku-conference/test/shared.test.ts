import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sessionInput } from "../src/shared/sessions.ts";
import { speakerInput } from "../src/shared/speakers.ts";
import { roomInput } from "../src/shared/rooms.ts";

const base = {
  title: "Building with Markdown",
  abstract: "Notes",
  roomId: "room-1",
  startsAt: "2031-09-15T09:30:00Z",
  endsAt: "2031-09-15T10:30:00+01:00",
  level: "intro",
  tracks: ["ai", "ai", "web"],
  speakerIds: ["s1", "s1", "s2"],
};

describe("session input", () => {
  it("accepts a valid session and counts repeated tracks and speakers once", () => {
    const parsed = sessionInput.parse(base);
    assert.deepEqual(parsed.tracks, ["ai", "web"]);
    assert.deepEqual(parsed.speakerIds, ["s1", "s2"]);
  });

  it("refuses a time with no zone", () => {
    assert.equal(sessionInput.safeParse({ ...base, startsAt: "2031-09-15T09:30:00" }).success, false);
  });

  it("refuses a session shorter than 15 minutes or longer than 3 hours", () => {
    assert.equal(sessionInput.safeParse({ ...base, endsAt: "2031-09-15T09:40:00Z" }).success, false);
    assert.equal(sessionInput.safeParse({ ...base, endsAt: "2031-09-15T13:00:00Z" }).success, false);
  });

  it("refuses an end that is not after the start", () => {
    assert.equal(sessionInput.safeParse({ ...base, endsAt: "2031-09-15T09:30:00Z" }).success, false);
  });

  it("refuses more than three tracks and an unknown track", () => {
    assert.equal(sessionInput.safeParse({ ...base, tracks: ["ai", "web", "data", "security"] }).success, false);
    assert.equal(sessionInput.safeParse({ ...base, tracks: ["cooking"] }).success, false);
  });
});

describe("speaker and room input", () => {
  it("checks website scheme and email", () => {
    const ok = { fullName: "Ada Park", email: "ada@example.com" };
    assert.equal(speakerInput.safeParse(ok).success, true);
    assert.equal(speakerInput.safeParse({ ...ok, website: "example.com" }).success, false);
    assert.equal(speakerInput.safeParse({ ...ok, email: "nope" }).success, false);
  });

  it("keeps room capacity between 10 and 2000 whole seats", () => {
    assert.equal(roomInput.safeParse({ name: "Hall", capacity: 9 }).success, false);
    assert.equal(roomInput.safeParse({ name: "Hall", capacity: 2001 }).success, false);
    assert.equal(roomInput.safeParse({ name: "Hall", capacity: 120 }).success, true);
  });
});
