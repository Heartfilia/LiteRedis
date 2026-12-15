import { useI18n } from '../i18n/index.js'

const { lang } = useI18n()

export function configResult(result) {
  if (result.message !== 'configuration changed or was deleted; reopen before saving') return result
  return {
    ...result,
    message: lang.value === 'en'
      ? 'This configuration was changed or deleted. Copy your edits and reopen it before saving.'
      : '配置已被修改或删除，未覆盖其他更改。请复制需要保留的内容，重新打开后再保存。',
  }
}

export function disconnectMessage(name, deleted) {
  if (lang.value === 'en') {
    return deleted ? `${name} was deleted in another window and disconnected.`
      : `Connection settings for ${name} changed in another window. Please reconnect.`
  }
  return deleted ? `连接「${name}」已在其他窗口删除，当前连接已断开。`
    : `连接「${name}」的配置已在其他窗口变更，请重新连接。`
}
