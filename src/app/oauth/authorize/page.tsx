import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/session";
import {
  getOAuthClient,
  mcpResourceUri,
  oauthClientAllowsRedirect
} from "@/lib/oauth-service";
import ConsentClient from "./consent-client";

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function OAuthAuthorizePage({
  searchParams
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const clientId = first(params.client_id);
  const redirectUri = first(params.redirect_uri);
  const state = first(params.state);
  const resource = first(params.resource) || mcpResourceUri();
  const responseType = first(params.response_type);
  const codeChallenge = first(params.code_challenge);
  const challengeMethod = first(params.code_challenge_method);
  const scope = first(params.scope) || "fleet.read";

  const client = clientId ? await getOAuthClient(clientId) : null;
  const validRequest = Boolean(
    client &&
    redirectUri &&
    oauthClientAllowsRedirect(client, redirectUri) &&
    responseType === "code" &&
    resource === mcpResourceUri() &&
    state.length > 0 && state.length <= 2048 && !/[\u0000-\u001F\u007F]/.test(state) &&
    /^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge) &&
    challengeMethod === "S256" &&
    scope.split(/\s+/).includes("fleet.read")
  );

  if (!validRequest || !client) {
    return (
      <main className="shell">
        <section className="panel" style={{ maxWidth: 620, margin: "10vh auto", padding: 32 }}>
          <h1>درخواست اتصال معتبر نیست</h1>
          <p>اطلاعات درخواست OAuth کامل یا معتبر نیست. از صفحه اتصال ChatGPT دوباره تلاش کنید.</p>
        </section>
      </main>
    );
  }

  const session = await getCurrentSession();
  if (!session) {
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: responseType,
      state,
      resource,
      code_challenge: codeChallenge,
      code_challenge_method: challengeMethod,
      scope
    });
    const returnTo = "/oauth/authorize?" + query.toString();
    redirect("/?returnTo=" + encodeURIComponent(returnTo));
  }

  return (
    <ConsentClient
      clientId={clientId}
      clientName={client.clientName}
      redirectUri={redirectUri}
      state={state}
      resource={resource}
      codeChallenge={codeChallenge}
      codeChallengeMethod={challengeMethod}
      accountLabel={session.identifierMasked}
    />
  );
}
