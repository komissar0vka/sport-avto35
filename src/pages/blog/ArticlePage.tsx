import { useParams, Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { ErrorState } from '../../components/ui/ErrorState'
import { useAsync } from '../../hooks/useAsync'
import { contentApi } from '../../api'
import { formatDate } from '../../utils/format'

export default function ArticlePage() {
  const { article: slug = '' } = useParams()
  const { data: article, loading, error } = useAsync(() => contentApi.getArticle(slug), [slug])

  if (loading) {
    return (
      <div className="container-page py-8">
        <div className="mx-auto mt-6 h-96 max-w-2xl animate-pulse rounded-2xl bg-graphite-100" />
      </div>
    )
  }

  if (error || !article) return <div className="container-page py-16"><ErrorState message="Статья не найдена" /></div>

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Блог', to: '/blog' }, { label: article.title }]} />
      <div className="mx-auto mt-6 max-w-2xl">
        <span className="text-xs font-medium uppercase tracking-wide text-accent">{article.category}</span>
        <h1 className="mt-2 text-3xl font-bold text-graphite-950 sm:text-4xl">{article.title}</h1>
        <p className="mt-2 text-sm text-graphite-400">{formatDate(article.date)}</p>

        <ImagePlaceholder seed={article.slug} icon="file" className="mt-6 h-64 w-full rounded-2xl sm:h-80" />

        <p className="mt-6 text-lg leading-relaxed text-graphite-700">{article.excerpt}</p>
        <p className="mt-4 leading-relaxed text-graphite-600">{article.content}</p>

        {article.relatedServiceSlug && (
          <Link to={`/service/${article.relatedServiceSlug}`}>
            <Button className="mt-6" icon={<Icon name="wrench" size={17} />}>
              Записаться на услугу
            </Button>
          </Link>
        )}
      </div>
    </div>
  )
}
