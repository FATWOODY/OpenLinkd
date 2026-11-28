import { normalizeNewsMarkdown } from "../../src/client/NewsMarkdown";

describe("normalizeNewsMarkdown", () => {
  it("does not convert existing markdown-linked mentions", () => {
    const input = "Credit [@evanpelle](https://github.com/evanpelle)";

    const result = normalizeNewsMarkdown(input);

    expect(result).toBe(input);
  });

  it("does not convert email addresses", () => {
    const input = "Contact support@openfront.io for help";

    const result = normalizeNewsMarkdown(input);

    expect(result).toBe(input);
  });
});
