import { formatMoney } from "@mifanwy/client"
import { locale } from "../config.ts"

export const money = (amount: number, currency: string) => formatMoney(amount, currency, locale)
/** "Black, L" */
export const optionText = (options: Record<string, string>) => Object.values(options).join(", ")
