# Incidente de segurança ou de dado pessoal

## Na primeira hora

1. **Conter.** Desligue o agente no painel. Com suspeita de acesso indevido, troque `SESSION_SECRET`
   (derruba todas as sessões), `WHATSAPP_TOKEN` e a senha do banco, e reinicie.
2. **Preservar.** Guarde os logs e uma cópia do banco antes de corrigir qualquer coisa.
3. **Anotar.** Quando começou, como foi percebido e quem está cuidando.

## Nas primeiras 24 horas

1. Levante quais clientes foram atingidos e quais dados. A tela de auditoria mostra exportações,
   correções, eliminações, aprovações e mudanças de preço, com quem fez.
2. Comunique a loja, que é a controladora, com o que já se sabe e o que ainda não se sabe.
3. A loja avalia com o jurídico a comunicação à ANPD e aos titulares.

## Depois

1. Corrija a causa e escreva o teste que teria pegado o problema.
2. Registre o que aconteceu, o alcance, a correção e o que muda para não repetir.

## Falhas comuns de operação

| Sinal | Onde olhar |
| --- | --- |
| Cliente não recebe resposta | "Mensagens que não chegaram ao cliente" nas métricas e `canal.falha_no_envio` no log |
| Tudo vai para vendedor | Situação do agente no painel, `modelo.falhou` no log e idade da última importação do estoque |
| Servidor não sobe | `config.invalida` ou política de preço inválida no banco |
