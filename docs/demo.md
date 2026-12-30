---
marp: true
paginate: true
---

# Contract Intelligence & Redlining Workbench

A procurement review of vendor terms against the Zycus Track B playbook

---

# Which payment term needs attention?

![bg right:42% contain](split-review.png)

Orchard Cloud asks for payment within 20 days. The buyer’s custom playbook requires at least 45 days.

The reviewer can propose 45 days or negotiate 60. The highlight identifies the deadline and leaves the invoice amount untouched.

---

# What supports a proposed edit?

The parser keeps section references and page information when it reads a contract. In AI mode, keyword and semantic search rank passages from that upload.

The workbench checks the quoted wording against the original. A conflicting deadline or uncertain scan sends the finding to a reviewer.

During an AI rate limit, local rules can still flag supported changes. The review records which stages used that fallback.

---

# One contract, two different decisions

In the Harbor agreement, section 1 lets the subscriber cancel at any time. It gives no notice period. The reviewer must confirm what the parties intend.

Section 3 gives the buyer fifteen (15) days to pay. The standard playbook supports a change to thirty (30) days.

The two-day support deadline in section 2 stays unchanged.

---

# Termination search found 14 more agreements

The local rules found 68 of 111 agreements with a termination for convenience clause, up from 54. Both runs produced six false positives.

The expanded search still missed 43 agreements. Reviewers should check the original before concluding that a right is absent.

The exploratory CUAD evaluation covered 365 contracts. The length limit excluded 145 others. The examples informed development.

---

# Which changes enter the working draft?

Word shows pending proposals and accepted edits as tracked changes. The text draft includes only the edits the reviewer accepts.

Reassess checks those edits against the same local rules. The decision history records what the reviewer changed or escalated.

The reviewer still needs to resolve open questions before approval.
