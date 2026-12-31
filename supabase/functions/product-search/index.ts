// Busca por GTIN: catalogo proprio primeiro, depois as fontes em sequencia. Sem dependencias.
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OSCBR = "https://gtin.rscsistemas.com.br";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const admin = (extra: Record<string, string> = {}) => ({ apikey: KEY, Authorization: `Bearer ${KEY}`, ...extra });

async function db(path: string, init: RequestInit = {}, extra: Record<string, string> = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: admin({ "Content-Type": "application/json", ...extra }) });
  if (!r.ok) throw new Error(`banco ${r.status}: ${await r.text()}`);
  const t = await r.text();
  return { data: t ? JSON.parse(t) : null, range: r.headers.get("content-range") };
}

export function gtinValido(g: string) {
  if (!/^(\d{8}|\d{12,14})$/.test(g)) return false;
  const c = g.padStart(14, "0");
  let t = 0;
  for (let i = 0; i < 13; i++) t += Number(c[i]) * (i % 2 ? 1 : 3);
  return (10 - (t % 10)) % 10 === Number(c[13]);
}
// Codigos internos de loja/balanca e cupons: nao identificam um produto global
const restrito = (g: string) => { const c = g.padStart(14, "0").slice(1); return /^(2|02|04|977|98|99)/.test(c); };
const texto = (v: unknown) => typeof v === "string" || typeof v === "number" ? String(v).replace(/[<>"`]/g, "").trim().slice(0, 300) || null : null;

async function token(versao: string): Promise<{ token?: string; status: number }> {
  const u = Deno.env.get("OSCBR_USUARIO"), s = Deno.env.get("OSCBR_SENHA");
  if (!u || !s) { const t = Deno.env.get("OSCBR_TOKEN"); return t ? { token: t.trim(), status: 200 } : { status: 0 }; }
  const r = await fetch(`${OSCBR}/api/${versao}/oauth/token`, { method: "POST", body: "", signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Basic " + btoa(`${u}:${s}`), Accept: "application/json", "User-Agent": "LanceCerto/1.0", "Content-Length": "0" } });
  if (!r.ok) return { status: r.status };
  return { token: (await r.json()).token, status: 200 };
}

async function oscbr(ean: string) {
  let ultimo = 0;
  for (const versao of ["v4", "v3"]) {
    const t = await token(versao);
    if (!t.token) { ultimo = t.status; if (t.status === 403) continue; break; }
    const r = await fetch(`${OSCBR}/api/${versao}/gtin/${ean}`, { signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json", "User-Agent": "LanceCerto/1.0" } });
    ultimo = r.status;
    if (r.status === 403) continue; // versao fora do plano ou limite
    if (!r.ok) break;
    return { status: 200, versao, token: t.token, dados: await r.json() };
  }
  return { status: ultimo, versao: "", token: "", dados: null };
}

type Achado = { nome: string | null; marca?: string | null; fabricante?: string | null; categoria?: string | null; conteudo?: string | null; unidade?: string | null; ncm?: string | null; cest?: string | null; imagem?: string | null };
type Resposta = { status: number; dados?: any; item?: Achado; versao?: string; token?: string };
const https = (v: unknown) => typeof v === "string" && /^https:\/\//.test(v) ? v.slice(0, 500) : null;

async function pedir(url: string, headers: Record<string, string>): Promise<Resposta> {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json", "User-Agent": "LanceCerto/1.0 (businesstalent.br@gmail.com)", ...headers } });
  return r.ok ? { status: 200, dados: await r.json() } : { status: r.status };
}

// Cada fonte: se esta configurada, limite diario padrao e como consultar. Para incluir outra, acrescente aqui.
const FONTES: Record<string, { ativa: () => boolean; limite: number; buscar: (ean: string) => Promise<Resposta> }> = {
  oscbr: {
    ativa: () => !!(Deno.env.get("OSCBR_TOKEN") || (Deno.env.get("OSCBR_USUARIO") && Deno.env.get("OSCBR_SENHA"))), limite: 100,
    buscar: async (ean) => {
      const r = await oscbr(ean);
      if (r.status !== 200) return { status: r.status };
      const d = r.dados?.produto ?? r.dados ?? {};
      return { status: 200, dados: r.dados, versao: r.versao, token: d.imagens?.length || d.link_foto ? r.token : "", item: {
        nome: texto(d.nome_acento) ?? texto(d.nome), marca: texto(d.marca), fabricante: texto(d.fabricante?.nome), categoria: texto(d.categoria),
        conteudo: d.conteudo?.quantidade ? texto(`${d.conteudo.quantidade} ${d.conteudo.unidade ?? ""}`) : null,
        unidade: texto(d.unid_abr ?? d.unidade_comercial?.codigo), ncm: texto(d.classificacao_fiscal?.ncm ?? d.ncm), cest: texto(d.classificacao_fiscal?.cest ?? d.cest) } };
    },
  },
  cosmos: {
    ativa: () => !!Deno.env.get("COSMOS_TOKEN"), limite: 25,
    buscar: async (ean) => {
      const r = await pedir(`https://api.cosmos.bluesoft.com.br/gtins/${ean}.json`, { "X-Cosmos-Token": Deno.env.get("COSMOS_TOKEN")!.trim(), "User-Agent": "Cosmos-API-Request" });
      const d = r.dados;
      if (d) r.item = { nome: texto(d.description), marca: texto(d.brand?.name), categoria: texto(d.gpc?.description), ncm: texto(d.ncm?.code), cest: texto(d.cest?.code), imagem: https(d.thumbnail) };
      return r;
    },
  },
  si5: {
    ativa: () => !!Deno.env.get("SI5_TOKEN"), limite: 30,
    buscar: async (ean) => {
      const r = await pedir(`https://global.si5.com.br/api/produtos/${ean}`, { Authorization: `Bearer ${Deno.env.get("SI5_TOKEN")!.trim()}` });
      const d = r.dados?.data ?? r.dados;
      if (d) r.item = { nome: texto(d.nome ?? d.descricao), marca: texto(d.marca?.nome ?? d.marca), categoria: texto(d.categoria?.nome ?? d.categoria),
        ncm: texto(d.ncm), cest: texto(d.cest_codigo), imagem: https(d.foto ?? d.foto_url ?? d.imagem ?? d.imagem_url) };
      return r;
    },
  },
  openfoodfacts: {
    ativa: () => Deno.env.get("OFF_DESLIGADO") !== "1", limite: 500,
    buscar: async (ean) => {
      const r = await pedir(`https://world.openfoodfacts.org/api/v2/product/${ean}.json?fields=product_name,product_name_pt,brands,quantity,categories,image_front_url`, {});
      if (!r.dados) return r;
      if (r.dados.status !== 1) return { status: 404 };
      const d = r.dados.product ?? {};
      r.item = { nome: texto(d.product_name_pt) ?? texto(d.product_name), marca: texto(d.brands), conteudo: texto(d.quantity), categoria: texto(d.categories), imagem: https(d.image_front_url) };
      return r;
    },
  },
};

async function guardarImagem(ean: string, gtin: string, versao: string, tk: string) {
  const r = await fetch(`${OSCBR}/api/${versao}/gtin/${ean}/image${versao === "v4" ? "?size=500" : ""}`, { signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${tk}`, "User-Agent": "LanceCerto/1.0" } });
  const tipo = r.headers.get("content-type")?.split(";")[0] ?? "";
  if (!r.ok || !["image/png", "image/jpeg"].includes(tipo)) return null;
  const bytes = await r.arrayBuffer();
  if (bytes.byteLength > 2_000_000) return null;
  const path = `${gtin}.${tipo === "image/png" ? "png" : "jpg"}`;
  const up = await fetch(`${URL_}/storage/v1/object/produtos/${path}`, { method: "POST", body: bytes, headers: admin({ "Content-Type": tipo, "x-upsert": "true" }) });
  return up.ok ? path : null;
}

async function urlImagem(path: string | null) {
  if (!path) return null;
  const r = await fetch(`${URL_}/storage/v1/object/sign/produtos/${path}`, { method: "POST", body: JSON.stringify({ expiresIn: 3600 }), headers: admin({ "Content-Type": "application/json" }) });
  return r.ok ? `${URL_}/storage/v1${(await r.json()).signedURL}` : null;
}

// Descricao: primeiro o nosso banco; se nada houver, candidatos do Open Food Facts.
// Candidato so e gravado quando o visitante o escolhe (a tela consulta o codigo).
async function porDescricao(termo: string) {
  const salvos = (await db("rpc/buscar_produtos", { method: "POST", body: JSON.stringify({ termo }) })).data ?? [];
  if (salvos.length) {
    const itens = await Promise.all(salvos.map(async (p: any) => ({ ...p, imagem_url: (await urlImagem(p.imagem_path)) ?? p.imagem_externa ?? null })));
    return json({ origem: "catalogo", itens });
  }
  const minuto = new Date(Date.now() - 6e4).toISOString();
  const usadas = Number((await db(`consultas?fonte=eq.openfoodfacts_busca&criado_em=gte.${minuto}&select=id&limit=1`, {}, { Prefer: "count=exact" })).range?.split("/")[1] ?? 0);
  if (!FONTES.openfoodfacts.ativa() || usadas >= 8) return json({ origem: "catalogo", itens: [], mensagem: "Nada no nosso banco. Tente o código de barras ou aguarde um minuto." });
  await db("consultas", { method: "POST", body: JSON.stringify({ gtin: "texto", fonte: "openfoodfacts_busca", resultado: "consultado" }) });
  const r = await pedir(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(termo)}&search_simple=1&action=process&json=1&page_size=10&fields=code,product_name,product_name_pt,brands,quantity,image_front_url`, {}).catch(() => ({ status: 599 } as Resposta));
  if (r.status !== 200) return json({ origem: "openfoodfacts", itens: [], mensagem: "A busca externa por descrição está indisponível agora." });
  const itens = (r.dados?.products ?? []).map((d: any) => ({ gtin: String(d.code ?? ""), nome: texto(d.product_name_pt) ?? texto(d.product_name), marca: texto(d.brands), conteudo: texto(d.quantity), imagem_url: https(d.image_front_url) }))
    .filter((x: any) => x.nome && gtinValido(x.gtin));
  return json({ origem: "openfoodfacts", itens });
}

export async function tratar(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erro: "Use POST" }, 405);
  try {
    // Pesquisa publica: sem login, com limite por visitante
    const ip = (req.headers.get("x-forwarded-for") ?? "?").split(",")[0].trim();
    const origemIp = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip + KEY)))).slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
    const desde = new Date(Date.now() - 6e5).toISOString();
    const n = Number((await db(`acessos_publicos?origem=eq.${origemIp}&criado_em=gte.${desde}&select=id&limit=1`, {}, { Prefer: "count=exact" })).range?.split("/")[1] ?? 0);
    if (n >= 30) return json({ erro: "Muitas pesquisas seguidas. Aguarde alguns minutos." }, 429);
    await db("acessos_publicos", { method: "POST", body: JSON.stringify({ origem: origemIp }) });
    await db(`acessos_publicos?criado_em=lt.${new Date(Date.now() - 864e5).toISOString()}`, { method: "DELETE" });

    const corpo = await req.json().catch(() => ({}));
    const termo = String(corpo.q ?? "").replace(/[<>"`]/g, " ").trim().slice(0, 80);
    const ean = String(corpo.ean ?? "").replace(/\s/g, "");
    if (!ean && termo.length >= 3) return await porDescricao(termo);
    if (!ean) return json({ erro: "Informe o código de barras ou ao menos 3 letras da descrição." }, 400);
    if (!gtinValido(ean)) return json({ erro: "Código de barras inválido. Confira os dígitos." }, 400);
    const gtin = ean.padStart(14, "0");
    const registrar = (fonte: string, resultado: string, http_status: number | null = null) =>
      db("consultas", { method: "POST", body: JSON.stringify({ gtin, fonte, resultado, http_status }) }, { Prefer: "return=representation" });
    const buscar = async () => (await db(`produtos?gtin=eq.${gtin}&select=*`)).data?.[0];
    const responder = async (p: Record<string, unknown>, origem: string, tentativas: unknown[] = []) => json({ encontrado: true, origem, tentativas, produto: { ...p, imagem_url: (await urlImagem((p.imagem_path as string) ?? null)) ?? p.imagem_externa ?? null } });

    const salvo = await buscar();
    if (salvo) { await registrar("catalogo", "encontrado"); return await responder(salvo, "catalogo"); }
    const off = async () => (await db(`produtos_off?gtin=eq.${gtin}&select=gtin,nome,marca,conteudo,categoria,imagem_externa`)).data?.[0];
    const salvoOff = await off();
    if (salvoOff) { await registrar("catalogo", "encontrado"); return await responder(salvoOff, "catalogo_off"); }
    if (restrito(ean)) return json({ encontrado: false, mensagem: "Código interno de loja ou balança: cadastre manualmente." });

    const semana = new Date(Date.now() - 7 * 864e5).toISOString();
    const horaAtras = new Date(Date.now() - 36e5).toISOString();
    const hoje = new Date().toISOString().slice(0, 10);
    const ordem = (Deno.env.get("ORDEM_FONTES") ?? "oscbr,cosmos,si5,openfoodfacts").split(",").map((x) => x.trim()).filter((x) => FONTES[x]);
    const tentativas: { fonte: string; resultado: string }[] = [];
    const incompleto = (p: any) => !p.marca || !(p.imagem_path || p.imagem_externa);
    let principal: any = null, origem = "";

    for (const nomeFonte of ordem) {
      const f = FONTES[nomeFonte];
      if (principal && (!incompleto(principal) || nomeFonte === "openfoodfacts")) break; // OFF nunca se mistura ao catalogo
      const anotar = (resultado: string) => tentativas.push({ fonte: nomeFonte, resultado });
      if (!f.ativa()) { anotar("sem_chave"); continue; }
      if ((await db(`consultas?gtin=eq.${gtin}&fonte=eq.${nomeFonte}&resultado=eq.nao_encontrado&criado_em=gte.${semana}&select=id&limit=1`)).data?.length) { anotar("nao_encontrado"); continue; }
      if ((await db(`consultas?fonte=eq.${nomeFonte}&resultado=eq.limite&criado_em=gte.${horaAtras}&select=id&limit=1`)).data?.length) { anotar("limite"); continue; }

      const linha = (await registrar(nomeFonte, "em_andamento")).data[0]; // reserva antes de chamar
      const fechar = async (resultado: string, http_status: number) => { anotar(resultado); await db(`consultas?id=eq.${linha.id}`, { method: "PATCH", body: JSON.stringify({ resultado, http_status }) }); };
      const usadas = Number((await db(`consultas?fonte=eq.${nomeFonte}&resultado=neq.limite_diario&criado_em=gte.${hoje}&select=id&limit=1`, {}, { Prefer: "count=exact" })).range?.split("/")[1] ?? 0);
      if (usadas > Number(Deno.env.get(`${nomeFonte.toUpperCase()}_LIMITE_DIA`) ?? f.limite)) { await fechar("limite_diario", 0); continue; }

      const r: Resposta = await f.buscar(ean).catch(() => ({ status: 599 }));
      if (r.status === 404) { await fechar("nao_encontrado", 404); continue; }
      if (r.status === 429 || r.status === 403) { await fechar("limite", r.status); continue; }
      if (r.status !== 200) { await fechar(r.status === 401 ? "chave_recusada" : "erro", r.status); continue; }
      const it = r.item;
      if (!it?.nome) { await fechar("sem_nome", 200); continue; }

      if (nomeFonte === "openfoodfacts") {
        await db("produtos_off?on_conflict=gtin", { method: "POST", body: JSON.stringify({ gtin, nome: it.nome, marca: it.marca, conteudo: it.conteudo, categoria: it.categoria, imagem_externa: it.imagem, dados: r.dados }) }, { Prefer: "resolution=ignore-duplicates" });
        principal = await off(); origem = nomeFonte; await fechar("encontrado", 200); break;
      }
      const { imagem, ...campos } = it;
      if (!principal) {
        const novo = { gtin, ...campos, imagem_externa: imagem ?? null, fonte: nomeFonte, completude: it.marca && it.categoria && it.conteudo ? "completo" : "parcial" };
        await db("produtos?on_conflict=gtin", { method: "POST", body: JSON.stringify(novo) }, { Prefer: "resolution=ignore-duplicates" });
        origem = nomeFonte;
      } else { // completa somente o que falta, sem sobrescrever
        const falta = Object.fromEntries(Object.entries({ ...campos, imagem_externa: imagem }).filter(([k, v]) => v && !principal[k]));
        if (Object.keys(falta).length) await db(`produtos?gtin=eq.${gtin}`, { method: "PATCH", body: JSON.stringify(falta) });
      }
      await db("produto_fontes", { method: "POST", body: JSON.stringify({ gtin, fonte: nomeFonte, dados: r.dados }) });
      if (r.token) {
        const path = await guardarImagem(ean, gtin, r.versao!, r.token).catch(() => null);
        if (path) await db(`produtos?gtin=eq.${gtin}`, { method: "PATCH", body: JSON.stringify({ imagem_path: path }) });
      }
      await fechar("encontrado", 200);
      principal = await buscar();
    }
    if (principal) return await responder(principal, origem, tentativas);
    return json({ encontrado: false, tentativas, mensagem: "Nenhuma fonte disponível trouxe este produto. Cadastre manualmente ou tente mais tarde." });
  } catch (e) {
    console.error(String(e));
    return json({ erro: "Erro interno na busca." }, 500);
  }
}
Deno.serve(tratar);
