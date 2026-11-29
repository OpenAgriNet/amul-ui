// GET /apps.json: the tiles this user may see, and nothing else.
// The full list is /etc/amul-platform/apps.json (outside the web root; in prod a ConfigMap from amul-infra,
// read on every request so a ConfigMap change shows without a restart). oauth2-proxy, the only way in,
// sends the user's Keycloak roles as X-Forwarded-Groups (realm roles "role:<role>", client roles
// "role:<client>:<role>") and drops any copy the browser sent.
// A tile's "access" is "any" (every signed-in user) or { client, roles }: shown to users holding any of
// those client roles. Anything else is never shown.
var fs = require("fs");
var LIST = "/etc/amul-platform/apps.json";

function groups(r) {
	var held = {};
	r.rawHeadersIn.forEach(function (h) {
		if (h[0].toLowerCase() !== "x-forwarded-groups") return;
		h[1].split(",").forEach(function (g) {
			g = g.trim();
			if (g) held[g] = true;
		});
	});
	return held;
}

function allowed(access, held) {
	if (access === "any") return true;
	if (!access || typeof access.client !== "string" || !Array.isArray(access.roles)) return false;
	return access.roles.some(function (role) {
		return held["role:" + access.client + ":" + role] === true;
	});
}

function list(r) {
	var apps;
	try {
		apps = JSON.parse(fs.readFileSync(LIST, "utf8"));
	} catch (e) {
		r.error("tiles: cannot read " + LIST + ": " + e.message);
		r.return(500);
		return;
	}
	var held = groups(r);
	r.headersOut["Content-Type"] = "application/json";
	r.return(200, JSON.stringify(apps.filter(function (app) {
		return allowed(app.access, held);
	})));
}

export default { list };
