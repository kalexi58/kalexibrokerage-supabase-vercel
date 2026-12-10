-- Agent messaging policies and private attachment access.
DROP POLICY IF EXISTS agents_select_own_account ON public.agents;
CREATE POLICY agents_select_own_account
ON public.agents
FOR SELECT TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS agents_select_managed_for_messaging ON public.agents;
CREATE POLICY agents_select_managed_for_messaging
ON public.agents
FOR SELECT TO authenticated
USING (public.has_permission(auth.uid(), 'agents.manage'));

GRANT SELECT, INSERT ON public.agent_messages TO authenticated;

DROP POLICY IF EXISTS agent_messages_read_conversation ON public.agent_messages;
CREATE POLICY agent_messages_read_conversation
ON public.agent_messages
FOR SELECT TO authenticated
USING (
  owner_user_id = auth.uid()
  OR public.has_permission(auth.uid(), 'agents.view')
  OR public.has_permission(auth.uid(), 'agents.manage')
);

DROP POLICY IF EXISTS agent_messages_send_conversation ON public.agent_messages;
CREATE POLICY agent_messages_send_conversation
ON public.agent_messages
FOR INSERT TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND (
    (
      owner_user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.agents a
        WHERE a.user_id = auth.uid()
          AND a.status = 'active'
          AND a.expires_at > now()
      )
    )
    OR
    (
      public.has_permission(auth.uid(), 'agents.manage')
      AND EXISTS (
        SELECT 1 FROM public.agents a
        WHERE a.user_id = owner_user_id
          AND a.status = 'active'
          AND a.expires_at > now()
      )
    )
  )
);

DROP POLICY IF EXISTS agent_message_attachments_read ON storage.objects;
CREATE POLICY agent_message_attachments_read
ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'kalexi-vault'
  AND (storage.foldername(name))[1] = 'agent-messages'
  AND (
    (storage.foldername(name))[2] = auth.uid()::text
    OR public.has_permission(auth.uid(), 'agents.view')
    OR public.has_permission(auth.uid(), 'agents.manage')
  )
);

DROP POLICY IF EXISTS agent_message_attachments_upload ON storage.objects;
CREATE POLICY agent_message_attachments_upload
ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'kalexi-vault'
  AND (storage.foldername(name))[1] = 'agent-messages'
  AND (storage.foldername(name))[3] = auth.uid()::text
  AND (
    (
      (storage.foldername(name))[2] = auth.uid()::text
      AND EXISTS (
        SELECT 1 FROM public.agents a
        WHERE a.user_id = auth.uid()
          AND a.status = 'active'
          AND a.expires_at > now()
      )
    )
    OR
    (
      public.has_permission(auth.uid(), 'agents.manage')
      AND EXISTS (
        SELECT 1 FROM public.agents a
        WHERE a.user_id::text = (storage.foldername(name))[2]
          AND a.status = 'active'
          AND a.expires_at > now()
      )
    )
  )
);
