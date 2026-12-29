# O que falta

## Pronto

- Valores em centavos inteiros, com formatação e leitura em português
- Motor de preço: margem mínima, teto por categoria, concessão por rodada, parcelamento com taxa
  real, validação da política
- Motor de avaliação de usado: estados, redutores, recusa automática, limite de queda, checklist
  guiado, tradução da resposta livre do cliente em opção do checklist
- Proposta de troca com conferência de margem do conjunto
- Auditor de saída: extração de valores, resolução de marcadores, conferência, frases proibidas
- Máquina de estados da conversa e catálogo fechado de ferramentas
- Pipeline entre modelo e envio, com repetição e escalonamento
- Execução das onze ferramentas sobre os repositórios
- Orquestrador: dedupe, aviso de conformidade, ciclo de ferramentas, escalonamento
- Camada de modelo: Ollama, compatível com OpenAI, simulador determinístico e contingência
  automática, com versão travada por identificador exato
- Canal WhatsApp Cloud API: envio, verificação do webhook e conferência de assinatura
- Persistência em PostgreSQL com tenant aplicado na consulta e reserva transacional
- Servidor HTTP com cabeçalhos de segurança
- Painel: fila, assumir e devolver conversa, aprovar proposta, trilha de auditoria, botão de
  desligar, simulador de conversa
- Configuração por loja validada por esquema
- Bateria de conversas de referência com executor
- Carga inicial do banco e conversa de demonstração no CI

- Triagem determinística antes do modelo: pedido de atendente, sinal de irritação
  e pedido de saída, conforme o Decreto 11.034/2022
- Áudio transcrito, foto lida como pré-avaliação e envio de imagem do produto
- Pré-avaliação obrigatória em toda mensagem com valor de troca
- Bloqueio de escassez e prazo sem comprovação da ferramenta
- Métricas de operação no painel e coleta pelo Prometheus
- Mensagem picotada agrupada, fila por telefone e repetição do envio
- Estoque, política de preço e tabela de troca pelo painel, com versão e trilha
- Aviso no celular do plantão
- Retomada com consentimento, limite de duas e horário da loja
- Expurgo de retenção e direitos do titular pelo painel
- Importação do estoque por CSV

## Depende da primeira loja

**1. Conector direto com o ERP**
O CSV atende qualquer sistema que exporte. O conector direto espera saber qual é o ERP.

**2. Credenciais da Meta e modelos aprovados**
Sem elas, o WhatsApp, o aviso do plantão fora da janela de 24 horas e a retomada ficam desligados.

**3. Fila gravada em disco**
Hoje a espera da mensagem picotada fica na memória. O encerramento normal atende o que falta, mas
uma queda brusca nesses segundos perde a mensagem.

## Depois

- Migração do modelo para servidor na loja, com contingência em nuvem
- Segunda loja, para provar que o custo de implantação cai
- Calibragem da tabela de troca comparando o valor conferido na loja com o cotado na conversa
