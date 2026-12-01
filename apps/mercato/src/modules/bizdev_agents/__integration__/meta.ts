export const integrationMeta = {
  description:
    'BizDev agent processes. Run the app with OM_BIZDEV_TEST_DOUBLES=1, OM_INTEGRATION_TEST=true and OM_AI_PROVIDER=bizdev-test-double so the agents use the scripted LLM test double (no live LLM or web calls), with queue workers running.',
  dependsOnModules: ['bizdev_agents', 'agent_orchestrator', 'workflows', 'bizdev_playbooks', 'prospects', 'outreach', 'customers'],
  requiredEnvVars: ['OM_BIZDEV_TEST_DOUBLES'],
}
