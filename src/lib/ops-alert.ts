// Quem recebe os e-mails de alerta técnico (OpenAI com erro, caixa do WhatsApp desconectada...).
// Fixo no servidor: o endpoint /alerts/email não aceita destinatário no corpo.
import { parseEmailList } from "@/lib/email";

export const OPS_ALERT_DEFAULT_TO = ["eduardy@tryadecorp.com.br"];

/** OPS_ALERT_EMAILS (lista separada por vírgula, espaço ou ;) tem prioridade; sem ela vale o padrão. Máx. 5 endereços. */
export function opsAlertRecipients(env: string | null | undefined): string[] {
  const list = parseEmailList(env ?? "").emails.slice(0, 5);
  return list.length ? list : OPS_ALERT_DEFAULT_TO;
}
