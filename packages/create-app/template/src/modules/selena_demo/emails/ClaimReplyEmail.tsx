import React from 'react'
import { Body, Column, Container, Head, Html, Link, Preview, Row, Section, Text } from '@react-email/components'

export type ClaimReplyEmailCopy = {
  brand: string
  tagline: string
  department: string
  preview: string
  claimLabel: string
  dateLabel: string
  handledBy: string
  replyHint: string
  footer: string
}

export type ClaimReplyEmailProps = {
  language: string
  subject: string
  body: string
  claimNumber: string | null
  dateLabel: string
  signerName: string | null
  replyAddress: string | null
  copy: ClaimReplyEmailCopy
}

const palette = {
  page: '#f3f4f6',
  card: '#ffffff',
  border: '#e5e7eb',
  accent: '#0f3b66',
  text: '#1f2937',
  muted: '#6b7280',
  band: '#f8fafc',
}

const font = 'Arial, Helvetica, sans-serif'

export function ClaimReplyEmail({ language, subject, body, claimNumber, dateLabel, signerName, replyAddress, copy }: ClaimReplyEmailProps) {
  const preview = copy.preview.replace('{claim}', claimNumber ?? '').trim()
  return (
    <Html lang={language}>
      <Head>
        <title>{subject}</title>
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: palette.page, fontFamily: font, margin: 0, padding: '24px 0' }}>
        <Container style={{ maxWidth: '600px', backgroundColor: palette.card, border: `1px solid ${palette.border}`, borderRadius: '8px', overflow: 'hidden' }}>
          <Section style={{ borderTop: `4px solid ${palette.accent}`, padding: '20px 28px 16px' }}>
            <Text style={{ margin: 0, fontSize: '20px', fontWeight: 700, letterSpacing: '0.5px', color: palette.accent }}>{copy.brand}</Text>
            <Text style={{ margin: '2px 0 0', fontSize: '13px', color: palette.muted }}>{copy.tagline}</Text>
          </Section>

          <Section style={{ backgroundColor: palette.band, borderTop: `1px solid ${palette.border}`, borderBottom: `1px solid ${palette.border}`, padding: '10px 28px' }}>
            <Row>
              <Column>
                {claimNumber ? (
                  <Text style={{ margin: 0, fontSize: '13px', color: palette.text }}>
                    {copy.claimLabel}: <strong>{claimNumber}</strong>
                  </Text>
                ) : null}
              </Column>
              <Column align="right">
                <Text style={{ margin: 0, fontSize: '13px', color: palette.muted }}>
                  {copy.dateLabel}: {dateLabel}
                </Text>
              </Column>
            </Row>
          </Section>

          <Section style={{ padding: '24px 28px 8px' }}>
            <Text style={{ margin: '0 0 16px', fontSize: '20px', lineHeight: 1.35, fontWeight: 700, color: palette.text }}>{subject}</Text>
            <Text style={{ margin: 0, fontSize: '15px', lineHeight: 1.6, color: palette.text, whiteSpace: 'pre-wrap' }}>{body}</Text>
          </Section>

          <Section style={{ padding: '16px 28px 24px' }}>
            <Section style={{ borderLeft: `3px solid ${palette.accent}`, padding: '4px 0 4px 14px' }}>
              <Text style={{ margin: 0, fontSize: '12px', color: palette.muted }}>{copy.handledBy}</Text>
              {signerName ? (
                <Text style={{ margin: '2px 0 0', fontSize: '15px', fontWeight: 700, color: palette.text }}>{signerName}</Text>
              ) : null}
              <Text style={{ margin: '2px 0 0', fontSize: '14px', color: palette.text }}>{copy.department}</Text>
              {replyAddress ? (
                <Text style={{ margin: '2px 0 0', fontSize: '14px' }}>
                  <Link href={`mailto:${replyAddress}`} style={{ color: palette.accent, textDecoration: 'none' }}>{replyAddress}</Link>
                </Text>
              ) : null}
            </Section>
          </Section>

          <Section style={{ borderTop: `1px solid ${palette.border}`, padding: '14px 28px' }}>
            <Text style={{ margin: 0, fontSize: '12px', lineHeight: 1.5, color: palette.muted }}>{copy.replyHint}</Text>
          </Section>
        </Container>
        <Text style={{ maxWidth: '600px', margin: '12px auto 0', fontSize: '11px', color: palette.muted, textAlign: 'center' }}>{copy.footer}</Text>
      </Body>
    </Html>
  )
}

export default ClaimReplyEmail
