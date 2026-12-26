//! Inicio de sesión con un proveedor OIDC (Authelia, Keycloak…). Papiro actúa como cliente
//! (Relying Party): Authorization Code + PKCE S256, id_token RS256 verificado contra el JWKS del
//! proveedor y userinfo para obtener el nombre, el correo y los grupos. La sesión resultante es la
//! misma cookie `papiro_session` que usa el login local, así que API, MCP y la interfaz no cambian.
use crate::{Oidc, auth, cfg, db, random_hex, store};
use axum::{
    Router,
    extract::{ConnectInfo, Query},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{Html, IntoResponse, Redirect, Response},
    routing::get,
};
use base64::Engine;
use rusqlite::{OptionalExtension, params};
use serde::Deserialize;
use serde_json::Value;
use std::{
    net::SocketAddr,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const COOKIE_STATE: &str = "papiro_oidc_state";

pub fn router() -> Router {
    Router::new()
        .route("/api/auth/oidc/login", get(login))
        .route("/api/auth/oidc/callback", get(callback))
}

#[derive(Clone, Deserialize)]
struct Discovery {
    issuer: String,
    authorization_endpoint: String,
    token_endpoint: String,
    userinfo_endpoint: String,
    jwks_uri: String,
}

#[derive(Deserialize)]
struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

fn enc(s: &str) -> String {
    s.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

fn page_error(status: StatusCode, msg: &str) -> Response {
    let esc = msg
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;");
    let body = format!(
        "<!doctype html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>\
         <title>Papiro</title></head><body style=\"font-family:system-ui,sans-serif;max-width:640px;margin:60px auto;padding:0 20px\">\
         <h2>No se pudo iniciar sesión con el proveedor SSO</h2><p>{esc}</p><p><a href=\"/\">Volver a Papiro</a></p></body></html>"
    );
    (status, Html(body)).into_response()
}

fn cookie_value<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .find_map(|part| {
            let (k, v) = part.split_once('=')?;
            (k.trim() == name).then(|| v.trim())
        })
}

fn ip_of(peer: SocketAddr, headers: &HeaderMap) -> String {
    let forwarded = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.rsplit(',').next())
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    let behind_proxy = match peer.ip().to_canonical() {
        std::net::IpAddr::V4(v) => v.is_private() || v.is_loopback(),
        std::net::IpAddr::V6(v) => v.is_loopback() || (v.segments()[0] & 0xfe00) == 0xfc00,
    };
    match (behind_proxy, forwarded) {
        (true, Some(f)) => f,
        _ => peer.ip().to_canonical().to_string(),
    }
}

fn fetch_json(url: &str, authorization: Option<&str>) -> Result<Value, String> {
    let mut req = crate::http().get(url).header("Accept", "application/json");
    if let Some(a) = authorization {
        req = req.header("Authorization", a);
    }
    let mut res = req
        .config()
        .timeout_global(Some(Duration::from_secs(15)))
        .http_status_as_error(false)
        .build()
        .call()
        .map_err(|e| format!("could not reach {url}: {e}"))?;
    let status = res.status();
    let v: Value = res
        .body_mut()
        .read_json()
        .map_err(|e| format!("unreadable response from {url} ({status}): {e}"))?;
    if !status.is_success() {
        let msg = v["error_description"]
            .as_str()
            .or(v["error"].as_str())
            .unwrap_or("unknown error");
        return Err(format!("{url} returned {status}: {msg}"));
    }
    Ok(v)
}

fn discovery(c: &Oidc) -> Result<Discovery, String> {
    let url = format!("{}/.well-known/openid-configuration", c.issuer.trim_end_matches('/'));
    let v = fetch_json(&url, None)?;
    let d: Discovery = serde_json::from_value(v).map_err(|e| format!("invalid OIDC discovery document: {e}"))?;
    if d.issuer.trim_end_matches('/') != c.issuer.trim_end_matches('/') {
        return Err(format!(
            "the provider issuer ({}) does not match PAPIRO_OIDC_ISSUER ({})",
            d.issuer, c.issuer
        ));
    }
    Ok(d)
}

fn b64url(s: &str) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(s.trim_end_matches('='))
        .map_err(|e| format!("invalid base64url in token: {e}"))
}

fn decode_part(s: &str) -> Result<Value, String> {
    serde_json::from_slice(&b64url(s)?).map_err(|e| format!("invalid JSON in token: {e}"))
}

fn der_len(out: &mut Vec<u8>, len: usize) {
    if len < 128 {
        out.push(len as u8);
    } else {
        let mut bytes = Vec::new();
        let mut n = len;
        while n > 0 {
            bytes.push((n & 0xff) as u8);
            n >>= 8;
        }
        bytes.reverse();
        out.push(0x80 | bytes.len() as u8);
        out.extend(bytes);
    }
}

fn der_int(bytes: &[u8]) -> Vec<u8> {
    let bytes = bytes.iter().copied().skip_while(|b| *b == 0).collect::<Vec<_>>();
    let value = if bytes.first().is_some_and(|b| b & 0x80 != 0) {
        let mut v = vec![0];
        v.extend_from_slice(&bytes);
        v
    } else if bytes.is_empty() {
        vec![0]
    } else {
        bytes
    };
    let mut out = vec![0x02];
    der_len(&mut out, value.len());
    out.extend(value);
    out
}

/// RSAPublicKey DER (PKCS#1): SEQUENCE { INTEGER n, INTEGER e }, que es lo que espera ring.
fn rsa_pkcs1_der(n: &[u8], e: &[u8]) -> Vec<u8> {
    let (ni, ei) = (der_int(n), der_int(e));
    let mut body = ni;
    body.extend(ei);
    let mut out = vec![0x30];
    der_len(&mut out, body.len());
    out.extend(body);
    out
}

fn verify_id_token(c: &Oidc, token: &str, jwks_uri: &str, nonce: &str) -> Result<Value, String> {
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 {
        return Err("invalid ID token format".into());
    }
    let header = decode_part(parts[0])?;
    if header["alg"].as_str() != Some("RS256") {
        return Err("unsupported ID token signature algorithm (RS256 required)".into());
    }
    let kid = header["kid"].as_str();
    let jwks = fetch_json(jwks_uri, None)?;
    let keys = jwks["keys"].as_array().ok_or("the JWKS has no keys")?;
    let key = keys
        .iter()
        .find(|k| {
            k["kty"].as_str() == Some("RSA")
                && k["use"].as_str().is_none_or(|u| u == "sig")
                && kid.is_none_or(|id| k["kid"].as_str() == Some(id))
        })
        .ok_or("the signing key was not found in the JWKS")?;
    let n = b64url(key["n"].as_str().ok_or("the JWK has no modulus")?)?;
    let e = b64url(key["e"].as_str().ok_or("the JWK has no exponent")?)?;
    let der = rsa_pkcs1_der(&n, &e);
    let sig = b64url(parts[2])?;
    let signed = format!("{}.{}", parts[0], parts[1]);
    ring::signature::UnparsedPublicKey::new(&ring::signature::RSA_PKCS1_2048_8192_SHA256, &der)
        .verify(signed.as_bytes(), &sig)
        .map_err(|_| "invalid ID token signature".to_string())?;

    let claims = decode_part(parts[1])?;
    if claims["iss"].as_str().unwrap_or("").trim_end_matches('/') != c.issuer.trim_end_matches('/') {
        return Err("ID token issuer does not match".into());
    }
    let aud_ok = match &claims["aud"] {
        Value::String(s) => s == &c.client_id,
        Value::Array(a) => a.iter().any(|x| x.as_str() == Some(c.client_id.as_str())),
        _ => false,
    };
    if !aud_ok {
        return Err("ID token audience does not match".into());
    }
    let exp = claims["exp"].as_i64().ok_or("ID token has no expiration")?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    if exp + 60 < now {
        return Err("ID token expired".into());
    }
    if claims["nonce"].as_str() != Some(nonce) {
        return Err("ID token nonce does not match".into());
    }
    if claims["sub"].as_str().is_none_or(str::is_empty) {
        return Err("ID token has no subject".into());
    }
    Ok(claims)
}

fn exchange(
    c: &Oidc,
    code: &str,
    redirect_uri: &str,
    verifier: &str,
    nonce: &str,
) -> Result<(Value, Value), String> {
    let d = discovery(c)?;
    let basic = format!(
        "Basic {}",
        base64::engine::general_purpose::STANDARD.encode(format!("{}:{}", c.client_id, c.client_secret))
    );
    let mut res = crate::http()
        .post(&d.token_endpoint)
        .header("Authorization", &basic)
        .header("Accept", "application/json")
        .config()
        .timeout_global(Some(Duration::from_secs(15)))
        .http_status_as_error(false)
        .build()
        .send_form([
            ("grant_type", "authorization_code"),
            ("code", code),
            ("redirect_uri", redirect_uri),
            ("code_verifier", verifier),
        ])
        .map_err(|e| format!("could not exchange the authorization code: {e}"))?;
    let status = res.status();
    let tok: Value = res
        .body_mut()
        .read_json()
        .map_err(|e| format!("unreadable token response ({status}): {e}"))?;
    if !status.is_success() {
        let msg = tok["error_description"]
            .as_str()
            .or(tok["error"].as_str())
            .unwrap_or("unknown error");
        return Err(format!("the identity provider rejected the code ({status}): {msg}"));
    }
    let id_token = tok["id_token"]
        .as_str()
        .ok_or("the identity provider did not return an id_token")?;
    let access = tok["access_token"]
        .as_str()
        .ok_or("the identity provider did not return an access_token")?;
    let claims = verify_id_token(c, id_token, &d.jwks_uri, nonce)?;
    let info = fetch_json(&d.userinfo_endpoint, Some(&format!("Bearer {access}")))?;
    Ok((claims, info))
}

fn claim(info: &Value, claims: &Value, names: &[&str]) -> Option<String> {
    names
        .iter()
        .find_map(|k| info[*k].as_str().or_else(|| claims[*k].as_str()))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
}

fn collect_groups(v: &Value, out: &mut Vec<String>) {
    match &v["groups"] {
        Value::Array(a) => out.extend(a.iter().filter_map(|x| x.as_str()).map(String::from)),
        Value::String(s) => out.extend(
            s.split(',')
                .map(|x| x.trim().to_string())
                .filter(|x| !x.is_empty()),
        ),
        _ => {}
    }
}

async fn login(headers: HeaderMap) -> Response {
    let Some(c) = cfg().oidc.clone() else {
        return page_error(StatusCode::NOT_FOUND, "SSO is not configured");
    };
    if auth::user_count() == 0 {
        return page_error(StatusCode::CONFLICT, "create the administrator account first");
    }
    let origin = crate::oauth::origin(&headers);
    if origin.is_empty() {
        return page_error(StatusCode::BAD_REQUEST, "cannot determine the public URL of Papiro");
    }
    let redirect_uri = format!("{origin}/api/auth/oidc/callback");
    let c2 = c.clone();
    let d = match tokio::task::spawn_blocking(move || discovery(&c2)).await {
        Ok(Ok(d)) => d,
        Ok(Err(e)) => return page_error(StatusCode::BAD_GATEWAY, &e),
        Err(e) => return page_error(StatusCode::INTERNAL_SERVER_ERROR, &format!("login task failed: {e}")),
    };

    let state = random_hex(32);
    let nonce = random_hex(32);
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("getrandom");
    let verifier = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(<sha2::Sha256 as sha2::Digest>::digest(verifier.as_bytes()));
    if let Err(e) = db::with(|db| {
        db.execute("DELETE FROM oidc_states WHERE expires < datetime('now')", [])?;
        db.execute(
            "INSERT INTO oidc_states(state_hash, verifier, nonce, expires) VALUES(?,?,?,datetime('now','+10 minutes'))",
            params![auth::sha(&state), verifier, nonce],
        )
    }) {
        return page_error(StatusCode::INTERNAL_SERVER_ERROR, &format!("could not start the login: {e}"));
    }

    let sep = if d.authorization_endpoint.contains('?') { '&' } else { '?' };
    let url = format!(
        "{}{}response_type=code&client_id={}&redirect_uri={}&scope={}&state={}&nonce={}&code_challenge={}&code_challenge_method=S256",
        d.authorization_endpoint,
        sep,
        enc(&c.client_id),
        enc(&redirect_uri),
        enc(&c.scopes),
        enc(&state),
        enc(&nonce),
        enc(&challenge)
    );
    let https = origin.starts_with("https://");
    let cookie = format!(
        "{COOKIE_STATE}={state}; Path=/api/auth/oidc; HttpOnly; SameSite=Lax; Max-Age=600{}",
        if https { "; Secure" } else { "" }
    );
    let mut res = Redirect::to(&url).into_response();
    if let Ok(v) = HeaderValue::from_str(&cookie) {
        res.headers_mut().append(header::SET_COOKIE, v);
    }
    res
}

async fn callback(
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(q): Query<CallbackQuery>,
) -> Response {
    let Some(c) = cfg().oidc.clone() else {
        return page_error(StatusCode::NOT_FOUND, "SSO is not configured");
    };
    if let Some(e) = q.error.as_deref() {
        let msg = q.error_description.as_deref().unwrap_or(e);
        return page_error(StatusCode::UNAUTHORIZED, &format!("the identity provider rejected the login: {msg}"));
    }
    let (Some(code), Some(state)) = (q.code.as_deref(), q.state.as_deref()) else {
        return page_error(StatusCode::BAD_REQUEST, "missing code or state in the SSO callback");
    };
    if cookie_value(&headers, COOKIE_STATE) != Some(state) {
        return page_error(StatusCode::BAD_REQUEST, "the login session has expired; try again");
    }
    let row: Option<(String, String)> = db::write(|db| {
        db.query_row(
            "DELETE FROM oidc_states WHERE state_hash=? AND expires > datetime('now') RETURNING verifier, nonce",
            [auth::sha(state)],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
    })
    .ok()
    .flatten();
    let Some((verifier, nonce)) = row else {
        return page_error(StatusCode::BAD_REQUEST, "invalid or expired login state");
    };
    let origin = crate::oauth::origin(&headers);
    if origin.is_empty() {
        return page_error(StatusCode::BAD_REQUEST, "cannot determine the public URL of Papiro");
    }
    let redirect_uri = format!("{origin}/api/auth/oidc/callback");
    let (code, redirect_uri) = (code.to_string(), redirect_uri);
    let c2 = c.clone();
    let exchanged = tokio::task::spawn_blocking(move || exchange(&c2, &code, &redirect_uri, &verifier, &nonce)).await;
    let (claims, info) = match exchanged {
        Ok(Ok(v)) => v,
        Ok(Err(e)) => return page_error(StatusCode::BAD_GATEWAY, &e),
        Err(e) => return page_error(StatusCode::INTERNAL_SERVER_ERROR, &format!("login task failed: {e}")),
    };

    let sub = claims["sub"].as_str().unwrap_or("");
    let email = claim(&info, &claims, &["email"]);
    let raw_user = claim(&info, &claims, &["preferred_username", "username", "email", "name"]).unwrap_or_default();
    let mut username = raw_user.split('@').next().unwrap_or("").trim().to_string();
    if username.is_empty() {
        username = format!("user-{}", sub.chars().take(8).collect::<String>());
    }
    let mut groups = Vec::new();
    collect_groups(&info, &mut groups);
    collect_groups(&claims, &mut groups);
    let ip = ip_of(peer, &headers);
    let user = match auth::oidc_login(
        sub,
        &username,
        email.as_deref(),
        &groups,
        &c.admin_group,
        &c.default_role,
        c.auto_register,
        &ip,
    ) {
        Ok(u) => u,
        Err(e) => return page_error(e.0, &e.1),
    };

    let https = origin.starts_with("https://");
    let session = match auth::new_session(user.id, https) {
        Ok(cookie) => cookie,
        Err(e) => return page_error(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    };
    store::audit(Some(&user), "logged in (SSO)", "", "");
    let mut res = Redirect::to("/").into_response();
    if let Ok(v) = HeaderValue::from_str(&session) {
        res.headers_mut().append(header::SET_COOKIE, v);
    }
    let clear = format!(
        "{COOKIE_STATE}=; Path=/api/auth/oidc; HttpOnly; SameSite=Lax; Max-Age=0{}",
        if https { "; Secure" } else { "" }
    );
    if let Ok(v) = HeaderValue::from_str(&clear) {
        res.headers_mut().append(header::SET_COOKIE, v);
    }
    res
}
