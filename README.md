# Atendente de WhatsApp com IA — Clínica Sorriso Vivo (demonstração)

Projeto de aprendizado: um atendente de WhatsApp com IA para uma clínica de dentista **fictícia**, criado para estudar como assistentes de IA atendem clientes de verdade — respondendo preços, consultando agenda, agendando e chamando um humano quando precisa.

## Como funciona (para quem está avaliando)

**Problema real:** clínicas e pequenos negócios perdem clientes porque demoram a responder no WhatsApp, principalmente fora do horário comercial.

**Método:**
1. **Constituição** — as regras do atendente escritas em linguagem simples: preços, horários, o que ele pode e não pode prometer (nunca inventar desconto, dor de dente chama humano na hora).
2. **Cérebro** — um modelo de IA (Gemini, plano gratuito) lê a constituição e conversa seguindo as regras, com ferramentas para consultar a agenda, agendar e salvar o cliente.
3. **Servidor** — um programa simples (Node, sem dependências) recebe as mensagens do WhatsApp pela API oficial da Meta, chama o cérebro e responde.
4. **Canal** — número de teste da Meta, com webhook verificado.

**O que eu fiz:** escrevi a constituição da clínica fictícia (preços realistas de mercado, marcados como simulação), testei o cérebro em 12 cenários (todos passaram), simulei as ferramentas de agenda, construí o servidor e liguei o webhook no número de teste.

**O que aprendi:** a ordem certa de construir um atendente é constituição → cérebro → ferramentas → canal. Testar o cérebro antes de ligar o canal evita gastar tempo depurando a parte errada. Também aprendi os limites da API oficial: sem verificação da empresa, a conta fica restrita para envio — por isso o projeto segue como demonstração testável, sem documentos de empresa fictícia.

**Tecnologias:** Node.js, API do WhatsApp (Meta), Gemini (AI Studio), Render (hospedagem gratuita).

**Estado:** servidor no ar em modo de teste; a ligação definitiva das chaves e a Etapa 5 (agenda e planilha reais) são os próximos passos. Segredos nunca ficam no código nem neste README — são configurados direto no servidor pelo dono do projeto.

## Sobre

Projeto criado para aprender a construir soluções com IA para problemas reais do dia a dia. É uma inspiração demonstrável, não um aplicativo terminado — nada está à venda por enquanto.
