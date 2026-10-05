import { Link } from 'react-router-dom'
import { EmptyState } from '../components/ui/EmptyState'
import { Button } from '../components/ui/Button'

export default function NotFoundPage() {
  return (
    <div className="container-page py-24">
      <EmptyState
        icon="warning"
        title="Страница не найдена"
        description="Возможно, страница была перемещена или удалена."
        action={
          <Link to="/">
            <Button>На главную</Button>
          </Link>
        }
      />
    </div>
  )
}
