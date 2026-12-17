# Etapa 4 — Servidor do atendente (teste local aprovado em 17/12/2026)

## O que foi construído
`server.mjs` (Node, sem dependências): recebe as mensagens do WhatsApp pela Meta (webhook), chama o cérebro (Gemini com a constituição + ferramentas) e responde pela API do WhatsApp.

Peças:
- **Verificação do webhook** — responde ao `hub.challenge` da Meta com nosso token de verificação.
- **Cérebro Gemini** — `generateContent` com `systemInstruction` (constituição) e `functionDeclarations` (consultar_agenda, agendar, salvar_cliente, chamar_humano), com histórico por cliente e loop de ferramentas (máx. 6 passos).
- **Cérebro mock** — regras simples para testar sem chave (preços da constituição, fluxo de agendamento, dor → humano, desconto → humano).
- **Agenda simulada** — amanhã com 08:00, 10:00 e 15:20 ocupados (troca por Google Calendar na Etapa 5).
- **Clientes** — gravados em `clientes.json` (troca por Google Sheets na Etapa 5).
- **`/status`** — mostra agenda, clientes e registros para acompanhar o teste.

## Testes locais (17/12/2026, cérebro mock) — todos passaram
1. Verificação do webhook com token certo → devolve o desafio. Token errado → 403.
2. "quanto custa a limpeza?" → "A limpeza custa R$ 280 e leva cerca de 40 minutos. Quer que eu agende um horário para você?"
3. "quero agendar limpeza amanhã às 10:00" → horário ocupado → ofereceu 08:40, 09:00, 09:40.
4. "pode ser às 11:20" → livre → pediu o nome.
5. "Carlos Silva" → agendou (código AG-1024), salvou o cliente, confirmou com endereço e regra de remarcação.
6. "estou com muita dor de dente" → chamou humano + orientou urgência.
7. "vocês dão desconto no Pix?" → não inventou desconto, chamou humano.

## O que falta para ligar de verdade
1. **Hospedar** o servidor num endereço HTTPS público gratuito (Render: dorme sem uso; Replit: bom para aprender).
2. **Configurar o webhook na Meta** (Etapa 3 da página): URL `https://SEU-SERVIDOR/webhook` + token de verificação `sorriso-vivo-verify` (trocar por um texto nosso definitivo) e assinar o campo `messages`.
3. **Segredos colados pelo usuário** (nunca no chat): `GEMINI_API_KEY` (chave do AI Studio) e `WHATSAPP_TOKEN` (token gerado na página da Meta — o temporário dura ~24h; para uso contínuo, gerar token permanente de usuário do sistema depois).
4. **Teste real**: usuário manda "quanto custa a limpeza?" para +1 555 667 3659 e o atendente responde R$ 280.
5. **Limite conhecido**: a conta está "restrita" até a verificação da empresa — o recebimento e todo o processamento funcionam; o envio da resposta pode ser recusado pela Meta até verificar. O servidor registra o resultado exato de cada envio em `/status`.

## Variáveis de ambiente
- `VERIFY_TOKEN` — texto nosso da verificação do webhook
- `WHATSAPP_TOKEN` — token de acesso da Meta
- `PHONE_NUMBER_ID` — 1648129928392514
- `GEMINI_API_KEY` — chave do AI Studio
- `GEMINI_MODEL` — padrão `gemini-2.5-flash`
- `BRAIN=mock` — força o cérebro de regras (teste sem chave)
