import { useEffect, useRef } from 'react'
import { Icon } from '../../components/ui/Icon'

// No rich-text library exists in this project (checked package.json) — contentEditable +
// document.execCommand is deprecated but still universally supported for exactly this small a
// feature set (bold/lists/headings/links/tables aren't even all needed at once). The server
// (server/src/manager.js's sanitizeDescriptionHtml) is the actual security boundary — it strips
// everything outside a small tag allowlist before this HTML is ever stored or re-rendered
// publicly, so what this editor lets the browser produce doesn't need to be trusted on its own.
export function RichTextEditor({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const lastValue = useRef(value)

  useEffect(() => {
    if (ref.current && value !== lastValue.current && document.activeElement !== ref.current) {
      ref.current.innerHTML = value
      lastValue.current = value
    }
  }, [value])

  function exec(cmd: string, arg?: string) {
    ref.current?.focus()
    document.execCommand(cmd, false, arg)
    handleInput()
  }

  function handleInput() {
    if (!ref.current) return
    const html = ref.current.innerHTML
    lastValue.current = html
    onChange(html)
  }

  function addLink() {
    const url = window.prompt('Ссылка (https://…)')
    if (url && /^https?:\/\//i.test(url)) exec('createLink', url)
  }

  const btn = 'flex h-8 w-8 items-center justify-center rounded-md text-[var(--a-text-secondary)] hover:bg-[#F0F1F3] hover:text-[var(--a-text)]'

  return (
    <div className="rounded-lg border border-[var(--a-border)]">
      <div className="flex flex-wrap gap-1 border-b border-[var(--a-border-light)] bg-[#FAFAFA] p-1.5">
        <button type="button" className={btn} title="Жирный" onClick={() => exec('bold')}><b>Ж</b></button>
        <button type="button" className={btn} title="Курсив" onClick={() => exec('italic')}><i>К</i></button>
        <button type="button" className={btn} title="Заголовок" onClick={() => exec('formatBlock', '<h3>')}>H</button>
        <button type="button" className={btn} title="Маркированный список" onClick={() => exec('insertUnorderedList')}>•—</button>
        <button type="button" className={btn} title="Нумерованный список" onClick={() => exec('insertOrderedList')}>1.</button>
        <button type="button" className={btn} title="Ссылка" onClick={addLink}><Icon name="arrowRight" size={14} /></button>
        <button type="button" className={btn} title="Обычный текст" onClick={() => exec('formatBlock', '<p>')}>¶</button>
      </div>
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        onInput={handleInput}
        onBlur={handleInput}
        className="min-h-[140px] px-3 py-2.5 text-sm text-[var(--a-text)] outline-none [&_h3]:text-base [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-[var(--a-accent)] [&_a]:underline"
      />
    </div>
  )
}
