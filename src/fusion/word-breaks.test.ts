import { describe, expect, test } from "bun:test";
import { fixWordBreaks } from "./word-breaks.ts";

describe("fixWordBreaks", () => {
  test("takes Indra's word breaks when the characters match", () => {
    expect(fixWordBreaks("a w ebapp m anner", "a webapp manner")).toBe("a webapp manner");
    expect(fixWordBreaks("Dialogue1", "Dialogue 1")).toBe("Dialogue 1");
  });
  test("keeps Paddle's punctuation when the word breaks are the same", () => {
    expect(fixWordBreaks("Good morning.", "Good morning")).toBe("Good morning.");
  });
  test("never copies a reading that holds a $", () => {
    expect(fixWordBreaks("f(x) < x for all", "f(x) < x$ for all")).toBe("f(x) < x for all");
  });
  test("keeps Paddle's reading when the characters differ", () => {
    expect(fixWordBreaks("Waring's problem", "Warings problen")).toBe("Waring's problem");
    expect(fixWordBreaks("May l help", "May I help")).toBe("May l help");
  });
  test("moves Indra's breaks into a line that holds the other one", () => {
    expect(fixWordBreaks("Boblikes", "Bob likes _ His mother likes _")).toBe("Bob likes");
    expect(fixWordBreaks("BLet's play.", "• Let's play.")).toBe("B Let's play.");
    expect(fixWordBreaks("Hello Boblikes", "Bob likes")).toBe("Hello Bob likes");
    expect(fixWordBreaks("co workers today", "coworkers")).toBe("coworkers today");
  });
  test("does not split a word where Indra's line lost a letter", () => {
    expect(fixWordBreaks("Let's read.", "Let's rea")).toBe("Let's read.");
    expect(fixWordBreaks("Hello world today", "ello world")).toBe("Hello world today");
  });
  test("keeps a short line's breaks: a few letters match by chance", () => {
    expect(fixWordBreaks("ab c", "xabcx yz")).toBe("ab c");
  });
});
