import { Layout } from "./components/Layout";
import { Alert } from "./components/ui";
import { useLocation } from "./lib/router";
import { FeedbackDetailPage, FeedbackFormPage, FeedbackListPage } from "./pages/feedback";
import { HomePage } from "./pages/home";
import { TopicDetailPage, TopicFormPage, TopicsListPage } from "./pages/topics";

function renderRoute(pathname: string) {
  const parts = pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter((part) => part !== "");
  const [resource, first, second] = parts;

  if (resource === undefined) {
    return <HomePage />;
  }
  if (resource === "topics") {
    if (first === undefined) return <TopicsListPage />;
    if (first === "new") return <TopicFormPage />;
    if (second === undefined) return <TopicDetailPage id={first} />;
    if (second === "edit") return <TopicFormPage id={first} />;
  }
  if (resource === "feedback") {
    if (first === undefined) return <FeedbackListPage />;
    if (first === "new") return <FeedbackFormPage />;
    if (second === undefined) return <FeedbackDetailPage id={first} />;
    if (second === "edit") return <FeedbackFormPage id={first} />;
  }
  return <Alert>Page not found.</Alert>;
}

export function App() {
  const { pathname } = useLocation();
  return (
    <Layout>
      <div key={pathname}>{renderRoute(pathname)}</div>
    </Layout>
  );
}
