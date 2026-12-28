import { check } from "@workhub/contracts/errors.ts";
import type { Account } from "./run.types.ts";
import type { Platform } from "@workhub/providers/platform.ts";

// Keep Git metadata separate from the persisted account and its ownership digest.
export async function commitIdentity(
  account: Account,
  platform: Pick<Platform, "api">,
) {
  const { provider, host, id, login } = account;
  check(
    (provider === "GitHub" || provider === "GitLab") &&
      /^[1-9]\d*$/.test(id) &&
      /^[a-z\d][a-z\d_.-]*$/i.test(login) &&
      /^[a-z\d.-]+$/i.test(host),
    "AUTH",
  );
  let email: string;
  if (provider === "GitHub" && host === "github.com") {
    email = id + "+" + login + "@users.noreply.github.com";
  } else {
    const user = await platform.api("user");
    check(
      String(user.id) === id &&
        (provider === "GitLab" ? user.username : user.login) === login,
      "AUTH",
    );
    // Do not substitute a private profile email or the machine's Git settings.
    email =
      provider === "GitLab"
        ? user.commit_email || user.public_email
        : user.email;
    if (!email) email = login + "@users.noreply." + host;
  }
  check(
    typeof email === "string" && /^[^\s<>@]+@[^\s<>@]+$/.test(email),
    "AUTH",
  );
  return { name: login, email };
}
