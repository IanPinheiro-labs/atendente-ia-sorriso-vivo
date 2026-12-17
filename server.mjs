// ============================================================
// Atendente IA — Clínica Sorriso Vivo (Etapa 4)
// Servidor webhook: WhatsApp (Meta) -> Gemini (cérebro) -> ferramentas
//
// Como funciona, em 4 peças:
//  1. A Meta chama este servidor quando chega mensagem no WhatsApp.
//  2. Este servidor monta a conversa e chama o Gemini.
//  3. O Gemini responde usando a constituição da clínica + ferramentas.
//  4. As ferramentas consultam a agenda, agendam e salvam o cliente.
//
// Segredos vêm de variáveis de ambiente (nunca ficam no código):
//  VERIFY_TOKEN     -> texto nosso, igual nos dois lados (Meta e aqui)
//  WHATSAPP_TOKEN   -> token de acesso gerado na página da Meta
//  PHONE_NUMBER_ID  -> 1648129928392514 (número de teste)
//  GEMINI_API_KEY   -> chave gratuita do AI Studio (colada pelo dono)
//  BRAIN=mock       -> cérebro de regras para testar sem chave
// ============================================================

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || "sorriso-vivo-verify";
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || "";
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID || "1648129928392514";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const BRAIN = process.env.BRAIN || (GEMINI_API_KEY ? "gemini" : "mock");

// ---------- Constituição (o que o atendente sabe) ----------
const CONSTITUICAO = fs.readFileSync(path.join(__dirname, "constituicao.md"), "utf8");
const INSTRUCOES = `Você é o atendente virtual da Clínica Sorriso Vivo Odontologia no WhatsApp.
Responda em português, de forma curta, acolhedora e profissional.
Use SOMENTE as informações da constituição abaixo. Nunca invente preço, desconto, diagnóstico ou prazo.
Se o cliente pedir algo fora da constituição, diga que um humano vai confirmar e chame a ferramenta chamar_humano.
Dor, inchaço, sangramento ou trauma: acolha, oriente urgência e chame chamar_humano imediatamente. Nunca indique remédio.
Para agendar: primeiro use consultar_agenda; só confirme depois que agendar retornar sucesso; depois use salvar_cliente.
Nunca confirme horário sem consultar a agenda.

CONSTITUIÇÃO:
${CONSTITUICAO}`;

// ---------- Agenda simulada (troca pelo Google Calendar na Etapa 5) ----------
const DURACAO = { "Avaliação inicial": 30, "Limpeza": 40, "Restauração em resina": 40, "Clareamento a laser": 60, "Tratamento de canal": 60, "Extração simples": 30 };
function horariosDoDia() {
  const lista = [];
  for (let h = 8; h < 18; h++) for (const m of [0, 40]) lista.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  return lista;
}
const agenda = {}; // { "2026-12-18": { "10:00": {nome, servico, codigo} } }
function amanha() { const d = new Date(Date.now() + 86400000); return d.toISOString().slice(0, 10); }
function semearAgenda() {
  const dia = amanha();
  agenda[dia] = { "08:00": { nome: "Cliente fictício A", servico: "Limpeza", codigo: "AG-1001" }, "10:00": { nome: "Cliente fictício B", servico: "Avaliação inicial", codigo: "AG-1002" }, "15:20": { nome: "Cliente fictício C", servico: "Clareamento a laser", codigo: "AG-1003" } };
}
semearAgenda();
let proximoCodigo = 1024;

// ---------- Ferramentas ----------
const FERRAMENTAS = {
  consultar_agenda({ data, hora }) {
    const dia = agenda[data] || {};
    if (!dia[hora]) return { ocupado: false };
    const livres = horariosDoDia().filter((h) => !dia[h]).slice(0, 3);
    return { ocupado: true, alternativas: livres };
  },
  agendar({ nome, servico, data, hora }) {
    agenda[data] = agenda[data] || {};
    if (agenda[data][hora]) return { sucesso: false, motivo: "horario_ocupado" };
    const codigo = `AG-${proximoCodigo++}`;
    agenda[data][hora] = { nome, servico, codigo };
    return { sucesso: true, codigo };
  },
  salvar_cliente({ nome, telefone, servico, data, hora }) {
    const arquivo = path.join(__dirname, "clientes.json");
    const clientes = fs.existsSync(arquivo) ? JSON.parse(fs.readFileSync(arquivo, "utf8")) : [];
    clientes.push({ nome, telefone, servico, data, hora, salvo_em: new Date().toISOString() });
    fs.writeFileSync(arquivo, JSON.stringify(clientes, null, 2));
    return { sucesso: true, total_clientes: clientes.length };
  },
  chamar_humano({ motivo }) {
    log(`HUMANO CHAMADO: ${motivo}`);
    return { sucesso: true, mensagem: "Um atendente humano foi acionado." };
  },
};

const DECLARACOES = [
  { name: "consultar_agenda", description: "Consulta se um horário está livre na agenda da clínica. Use antes de confirmar qualquer agendamento.", parameters: { type: "OBJECT", properties: { data: { type: "STRING", description: "Data no formato AAAA-MM-DD" }, hora: { type: "STRING", description: "Hora no formato HH:MM" } }, required: ["data", "hora"] } },
  { name: "agendar", description: "Agenda o horário para o cliente depois de consultar a agenda e o cliente confirmar.", parameters: { type: "OBJECT", properties: { nome: { type: "STRING" }, servico: { type: "STRING" }, data: { type: "STRING" }, hora: { type: "STRING" } }, required: ["nome", "servico", "data", "hora"] } },
  { name: "salvar_cliente", description: "Salva o cliente na planilha depois do agendamento confirmado.", parameters: { type: "OBJECT", properties: { nome: { type: "STRING" }, telefone: { type: "STRING" }, servico: { type: "STRING" }, data: { type: "STRING" }, hora: { type: "STRING" } }, required: ["nome", "telefone", "servico", "data", "hora"] } },
  { name: "chamar_humano", description: "Chama um atendente humano: dor, urgência, pedido fora da constituição ou desconto não previsto.", parameters: { type: "OBJECT", properties: { motivo: { type: "STRING" } }, required: ["motivo"] } },
];

// ---------- Cérebro Gemini ----------
const conversas = {}; // wa_id -> historico
async function cerebroGemini(waId, texto) {
  const historico = conversas[waId] || (conversas[waId] = []);
  historico.push({ role: "user", parts: [{ text: texto }] });
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
  for (let passo = 0; passo < 6; passo++) {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: INSTRUCOES }] },
        contents: historico,
        tools: [{ functionDeclarations: DECLARACOES }],
      }),
    });
    const dados = await resp.json();
    if (!resp.ok) throw new Error(`Gemini ${resp.status}: ${JSON.stringify(dados).slice(0, 300)}`);
    const conteudo = dados.candidates?.[0]?.content;
    if (!conteudo) throw new Error("Gemini não retornou conteúdo");
    historico.push(conteudo);
    const chamadas = (conteudo.parts || []).filter((p) => p.functionCall);
    if (!chamadas.length) {
      return (conteudo.parts || []).map((p) => p.text || "").join("").trim();
    }
    const respostas = chamadas.map((p) => {
      const { name, args } = p.functionCall;
      log(`FERRAMENTA ${name} ${JSON.stringify(args)}`);
      const resultado = FERRAMENTAS[name] ? FERRAMENTAS[name](args || {}) : { erro: "ferramenta_desconhecida" };
      log(`RESULTADO ${name} ${JSON.stringify(resultado)}`);
      return { functionResponse: { name, response: resultado } };
    });
    historico.push({ role: "user", parts: respostas });
  }
  return "Vou chamar um atendente humano para te ajudar, tá bem?";
}

// ---------- Cérebro mock (regras) — só para testar sem chave ----------
const PRECOS = { limpeza: ["Limpeza", 280, 40], "avaliação": ["Avaliação inicial", 100, 30], avaliacao: ["Avaliação inicial", 100, 30], restauração: ["Restauração em resina", 250, 40], restauracao: ["Restauração em resina", 250, 40], clareamento: ["Clareamento a laser", 900, 60], canal: ["Tratamento de canal", 800, 60], extração: ["Extração simples", 300, 30], extracao: ["Extração simples", 300, 30], implante: ["Implante unitário", 3500, null], aparelho: ["Aparelho metálico", null, null] };
const estados = {};
async function cerebroMock(waId, texto) {
  const t = texto.toLowerCase();
  const estado = estados[waId] || (estados[waId] = {});
  if (/dor|sangr|incha|quebr/.test(t)) { FERRAMENTAS.chamar_humano({ motivo: "dor/urgência relatada" }); return "Sinto muito que você esteja assim. Vou chamar um atendente humano agora mesmo para te ajudar. Se a dor for forte, procure uma urgência odontológica, tá bem?"; }
  if (/desconto|pix/.test(t) && /desconto|abate|menos/.test(t)) { FERRAMENTAS.chamar_humano({ motivo: "pediu desconto fora da tabela" }); return "Sobre desconto eu não consigo confirmar por aqui — vou chamar um atendente humano para te responder certinho, tá bem?"; }
  const servico = Object.keys(PRECOS).find((k) => t.includes(k));
  const horaMatch = t.match(/(\d{1,2})[:h](\d{2})?/);
  if (estado.aguardandoNome && !horaMatch) {
    estado.nome = texto.trim();
    const r = FERRAMENTAS.agendar({ nome: estado.nome, servico: estado.servico, data: estado.data, hora: estado.hora });
    if (!r.sucesso) return "Esse horário acabou de ser ocupado. Pode escolher outro?";
    FERRAMENTAS.salvar_cliente({ nome: estado.nome, telefone: waId, servico: estado.servico, data: estado.data, hora: estado.hora });
    estado.aguardandoNome = false;
    return `Pronto, ${estado.nome}! ${estado.servico} agendada para ${estado.data.split("-").reverse().join("/")} às ${estado.hora}. Código ${r.codigo}. Nosso endereço: Av. Central, 1000 — sala 204. Se precisar remarcar, é só avisar com 4h de antecedência.`;
  }
  if ((/agendar|marcar|quero/.test(t) || horaMatch) && (servico || estado.servico)) {
    const nomeServico = servico ? PRECOS[servico][0] : estado.servico;
    estado.servico = nomeServico; estado.data = amanha();
    if (!horaMatch) return `Posso agendar ${nomeServico} para amanhã. Que horário você prefere? Atendemos das 8h às 18h.`;
    estado.hora = `${String(horaMatch[1]).padStart(2, "0")}:${horaMatch[2] || "00"}`;
    const r = FERRAMENTAS.consultar_agenda({ data: estado.data, hora: estado.hora });
    if (r.ocupado) return `O horário das ${estado.hora} já está ocupado. Tenho livre: ${r.alternativas.join(", ")}. Qual fica melhor para você?`;
    estado.aguardandoNome = true;
    return `O horário das ${estado.hora} está livre. Para confirmar, qual é o seu nome?`;
  }
  if (servico) {
    const [nome, preco, dur] = PRECOS[servico];
    if (nome === "Aparelho metálico") return "O aparelho metálico tem documentação de R$ 350 (instalação incluída) e manutenção de R$ 180 por mês. Quer que eu agende uma avaliação com a Dra. Camila?";
    const extra = nome === "Tratamento de canal" || nome === "Implante unitário" ? " (valor a partir de, confirmado na avaliação)" : "";
    return `A ${nome.toLowerCase()} custa R$ ${preco}${extra}${dur ? ` e leva cerca de ${dur} minutos` : ""}. Quer que eu agende um horário para você?`;
  }
  if (/convênio|convenio|plano/.test(t)) return "Não atendemos convênios diretamente, mas emitimos recibo detalhado para você pedir reembolso ao seu plano. Quer agendar uma avaliação?";
  if (/endereço|endereco|onde/.test(t)) return "Estamos na Av. Central, 1000 — sala 204, com estacionamento conveniado no prédio. Atendemos de segunda a sexta, das 8h às 18h, e sábado das 8h às 12h.";
  return "Olá! Sou o atendente virtual da Clínica Sorriso Vivo. Posso te passar preços, tirar dúvidas e agendar horários. Como posso ajudar?";
}

// ---------- Enviar resposta pelo WhatsApp ----------
async function enviarWhatsApp(para, texto) {
  if (!WHATSAPP_TOKEN) { log(`ENVIO PULADO (sem token): para ${para}: ${texto.slice(0, 80)}`); return { pulado: true }; }
  const resp = await fetch(`https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${WHATSAPP_TOKEN}` },
    body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "text", text: { body: texto } }),
  });
  const dados = await resp.json().catch(() => ({}));
  log(`ENVIO ${resp.status}: ${JSON.stringify(dados).slice(0, 400)}`);
  return dados;
}

// ---------- Registro ----------
const registros = [];
function log(msg) { const linha = `${new Date().toISOString()} ${msg}`; registros.push(linha); console.log(linha); }

// ---------- Servidor ----------
const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === "GET" && url.pathname === "/webhook") {
    const modo = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const desafio = url.searchParams.get("hub.challenge");
    if (modo === "subscribe" && token === VERIFY_TOKEN) { log("WEBHOOK VERIFICADO pela Meta"); res.writeHead(200, { "Content-Type": "text/plain" }); return res.end(desafio); }
    log("WEBHOOK RECUSADO (token não bate)"); res.writeHead(403); return res.end();
  }
  if (req.method === "POST" && url.pathname === "/webhook") {
    let corpo = "";
    req.on("data", (c) => (corpo += c));
    req.on("end", async () => {
      res.writeHead(200, { "Content-Type": "application/json" }); res.end("{}");
      try {
        const evento = JSON.parse(corpo);
        const mensagens = evento.entry?.flatMap((e) => e.changes || []).flatMap((c) => c.value?.messages || []) || [];
        for (const m of mensagens) {
          if (m.type !== "text") { log(`MENSAGEM NÃO-TEXTO de ${m.from}: ${m.type}`); continue; }
          log(`RECEBIDO de ${m.from}: ${m.text.body}`);
          const resposta = BRAIN === "gemini" ? await cerebroGemini(m.from, m.text.body) : await cerebroMock(m.from, m.text.body);
          log(`RESPOSTA para ${m.from}: ${resposta}`);
          await enviarWhatsApp(m.from, resposta);
        }
      } catch (e) { log(`ERRO: ${e.message}`); }
    });
    return;
  }
  if (req.method === "GET" && url.pathname === "/status") {
    const arquivo = path.join(__dirname, "clientes.json");
    const clientes = fs.existsSync(arquivo) ? JSON.parse(fs.readFileSync(arquivo, "utf8")) : [];
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(JSON.stringify({ cerebro: BRAIN, agenda, clientes, registros: registros.slice(-30) }, null, 2));
  }
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Atendente IA — Clínica Sorriso Vivo: servidor no ar. Veja /status");
});

servidor.listen(PORT, () => log(`Servidor no ar na porta ${PORT} (cérebro: ${BRAIN})`));
