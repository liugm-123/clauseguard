import { ChevronDown, CircleHelp } from 'lucide-react'

const sections = [
  {
    title: '适用范围',
    body: '重点覆盖房屋租赁、实习、三方就业和培训贷。结果用于签约前排查，不保证发现所有风险，也不判断合同是否有效。复杂或重大合同请咨询专业律师。',
  },
  {
    title: '如何阅读报告',
    body: '先核对高风险条款及对应原文，再查看相关法律资料。检索到的资料不一定直接适用于具体条款。协商建议是草稿，应结合实际情况修改后再使用。',
  },
  {
    title: '数据如何处理',
    body: '规则审查将正文提交给本站服务，不调用外部模型。AI 审查、照片识别、AI 生成协商函和浏览器语音输入可能向外部服务发送数据，启用前会提示。提交前请移除不必要的身份与联系方式。',
  },
]

export function ReviewGuide() {
  return (
    <details id="review-guide" className="guide panel mx-4 mt-4 md:mx-6">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-slate-200">
        <span className="flex items-center gap-2"><CircleHelp className="h-4 w-4 text-[#d7bd89]" aria-hidden="true" /> 使用范围与数据说明</span>
        <ChevronDown className="guide-chevron h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
      </summary>
      <div className="grid gap-5 border-t border-[#344157] px-4 py-4 md:grid-cols-3 md:gap-7">
        {sections.map(({ title, body }) => (
          <section key={title}>
            <h2 className="text-sm font-semibold text-[#d7bd89]">{title}</h2>
            <p className="mt-2 text-xs leading-6 text-slate-300">{body}</p>
          </section>
        ))}
      </div>
    </details>
  )
}
