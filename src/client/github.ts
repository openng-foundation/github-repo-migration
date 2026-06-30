import { Octokit } from "@octokit/rest";
import { throttling } from "@octokit/plugin-throttling";

const ThrottledOctokit = Octokit.plugin(throttling);

export type GitHubClient = Octokit;

export function createOctokit(token: string): GitHubClient {
  return new ThrottledOctokit({
    auth: token,
    throttle: {
      onRateLimit: (retryAfter, options, _octokit, retryCount) => {
        console.warn(
          `Rate limit hit for ${options.method} ${options.url}; retrying after ${retryAfter}s (attempt ${retryCount + 1})`,
        );
        if (retryCount < 3) {
          return true;
        }
        return false;
      },
      onSecondaryRateLimit: (retryAfter, options, _octokit, retryCount) => {
        console.warn(
          `Secondary rate limit for ${options.method} ${options.url}; retrying after ${retryAfter}s`,
        );
        if (retryCount < 2) {
          return true;
        }
        return false;
      },
    },
  });
}

export async function paginateAll<T>(
  request: (page: number) => Promise<{ data: T[] }>,
): Promise<T[]> {
  const results: T[] = [];
  let page = 1;

  while (true) {
    const { data } = await request(page);
    if (data.length === 0) {
      break;
    }
    results.push(...data);
    if (data.length < 100) {
      break;
    }
    page += 1;
  }

  return results;
}
