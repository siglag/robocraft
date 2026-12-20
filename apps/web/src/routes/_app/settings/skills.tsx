import { createFileRoute } from '@tanstack/react-router';
import { Section } from '@/components/page';
import { SkillsPanel } from '@/components/SkillsPanel';

export const Route = createFileRoute('/_app/settings/skills')({ component: Skills });

function Skills() {
  return (
    <Section
      title="Skills"
      description="How-tos Friday follows: how to use a system, how you like a job done. Friday reads a skill when a task needs it."
    >
      <SkillsPanel />
    </Section>
  );
}
