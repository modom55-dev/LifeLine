import { Toaster } from "sonner";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import BackToTop from "./components/BackToTop";
import NavBar from "./components/NavBar";
import Workspace from "./pages/Workspace";
import Member from "./pages/Member";
import Newsletter from "./pages/Newsletter";
import Access from "./pages/Access";
import NotFound from "./pages/NotFound";
import { AlertsPage } from "./pages/Alerts";
import { PrayerLinePage } from "./pages/PrayerLine";
import { LeadersPage, ServingPage, SignupsPage, TextsPage, VoicePage, WallPage } from "./pages/Community";
import { GroupPage, GroupsPage } from "./pages/Groups";
import { TextsJoinPage } from "./pages/ChurchTexts";
import { VoicePrayerPage } from "./pages/VoicePrayer";
import { StaffCheckinPage, StaffLogPage } from "./pages/StaffCheckin";

export default function App() {
  return (
    <ErrorBoundary>
      <Toaster position="bottom-right" richColors />
      <NavBar />
      <Switch>
        <Route path="/" component={Workspace} />
        <Route path="/admin" component={Workspace} />
        <Route path="/admin/:section" component={Workspace} />
        <Route path="/c/wholelife/newsletter" component={Newsletter} />
        <Route path="/c/wholelife/groups" component={GroupsPage} />
        <Route path="/c/wholelife/groups/:id" component={GroupPage} />
        <Route path="/c/wholelife/serving" component={TextsJoinPage} />
        <Route path="/c/wholelife/texts" component={TextsJoinPage} />
        <Route path="/c/wholelife/prayer" component={VoicePrayerPage} />
        <Route path="/c/wholelife" component={Member} />
        <Route path="/access" component={Access} />
        <Route path="/alerts" component={AlertsPage} />
        <Route path="/prayer" component={PrayerLinePage} />
        <Route path="/leaders" component={LeadersPage} />
        <Route path="/serving" component={ServingPage} />
        <Route path="/texts" component={TextsPage} />
        <Route path="/voice" component={VoicePage} />
        <Route path="/wall" component={WallPage} />
        <Route path="/signups" component={SignupsPage} />
        <Route path="/checkin" component={StaffCheckinPage} />
        <Route path="/staff" component={StaffLogPage} />
        <Route path="/404" component={NotFound} />
        <Route component={NotFound} />
      </Switch>
      <BackToTop />
    </ErrorBoundary>
  );
}
