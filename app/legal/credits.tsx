import { LegalDocumentScreen } from '@/src/components/LegalDocumentScreen';
import { creditsSections } from '@/src/legal/content';

export default function CreditsScreen() {
  return <LegalDocumentScreen title="Credits" sections={creditsSections} />;
}
