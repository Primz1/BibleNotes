import { LegalDocumentScreen } from '@/src/components/LegalDocumentScreen';
import { termsSections } from '@/src/legal/content';

export default function TermsScreen() {
  return <LegalDocumentScreen title="Terms of Use" sections={termsSections} />;
}
