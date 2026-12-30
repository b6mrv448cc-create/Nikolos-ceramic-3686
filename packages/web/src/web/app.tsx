import { Route, Switch } from "wouter";
import Index from "./pages/index";
import AdminPage from "./pages/admin";
import TermsPage from "./pages/terms";
import { Provider } from "./components/provider";
import { AgentFeedback } from "@runablehq/website-runtime";
import { CartProvider } from "./lib/cart";

function App() {
  return (
    <Provider>
      <CartProvider>
        <Switch>
          <Route path="/admin" component={AdminPage} />
          <Route path="/admin/login" component={AdminPage} />
          <Route path="/terms" component={TermsPage} />
          <Route path="/">
            <>
              <Index />
              {import.meta.env.DEV && <AgentFeedback />}
            </>
          </Route>
        </Switch>
      </CartProvider>
    </Provider>
  );
}

export default App;
