import { Typography } from '@mui/material';
import { Route, Routes } from 'react-router';
import { Layout } from './Layout.tsx';
import { Home } from './pages/Home.tsx';
import { OrganisationDetail, OrganisationEdit, OrganisationList, OrganisationNew } from './pages/Organisations.tsx';
import { ProposalDetail, ProposalEdit, ProposalList, ProposalNew } from './pages/Proposals.tsx';
import { ReviewList } from './pages/Reviews.tsx';
import { ReviewerDetail, ReviewerEdit, ReviewerList, ReviewerNew } from './pages/Reviewers.tsx';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="organisations" element={<OrganisationList />} />
        <Route path="organisations/new" element={<OrganisationNew />} />
        <Route path="organisations/:id" element={<OrganisationDetail />} />
        <Route path="organisations/:id/edit" element={<OrganisationEdit />} />
        <Route path="reviewers" element={<ReviewerList />} />
        <Route path="reviewers/new" element={<ReviewerNew />} />
        <Route path="reviewers/:id" element={<ReviewerDetail />} />
        <Route path="reviewers/:id/edit" element={<ReviewerEdit />} />
        <Route path="proposals" element={<ProposalList />} />
        <Route path="proposals/new" element={<ProposalNew />} />
        <Route path="proposals/:id" element={<ProposalDetail />} />
        <Route path="proposals/:id/edit" element={<ProposalEdit />} />
        <Route path="reviews" element={<ReviewList />} />
        <Route path="*" element={<Typography variant="h5">Page not found</Typography>} />
      </Route>
    </Routes>
  );
}
